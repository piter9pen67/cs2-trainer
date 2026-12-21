import { analytics } from "./analytics.js";
import * as oidc from "openid-client";
import { existsSync } from "node:fs";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, appendFileSync } from "node:fs";
import { create, change, sweep, schedule, occupiedCoaches, check, day } from "./rules.js";

const dir = process.env.DATA_DIR || "data",
  prod = process.env.NODE_ENV === "production";
mkdirSync(dir, { recursive: true });
if (existsSync(dir + "/providers.env"))
  process.loadEnvFile(dir + "/providers.env");
const db = new DatabaseSync(dir + "/reviews.db");
db.exec(
  "PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,role TEXT,salt TEXT,hash BLOB,proof TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER,expires INTEGER); CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,body TEXT)",
);
const counter = /^[1-9]\d{0,11}$/.test(process.env.YANDEX_METRIKA_ID || "")
  ? Number(process.env.YANDEX_METRIKA_ID) : null;
const metrics = analytics(db, prod, counter);
const sql = (s) => db.prepare(s),
  random = () => randomBytes(32).toString("hex");
const hash = (p, s) =>
  promisify(scrypt)(p, s, 64, { N: 32768, maxmem: 67108864 });
async function add(email, password, role) {
  const salt = random(),
    key = await hash(password, salt);
  check(
    !sql("SELECT id FROM users WHERE email=?").get(email),
    "Адрес уже занят",
    409,
  );
  return sql("INSERT INTO users(email,role,salt,hash) VALUES(?,?,?,?)").run(
    email,
    role,
    salt,
    key,
  ).lastInsertRowid;
}
db.exec(
  "CREATE TABLE IF NOT EXISTS recovery(uid INTEGER PRIMARY KEY, digest TEXT UNIQUE)",
);
const digest = (value) => createHash("sha256").update(value).digest("hex");
function issueCode(uid) {
  const code = random().slice(0, 32);
  sql("INSERT OR REPLACE INTO recovery VALUES (?,?)").run(uid, digest(code));
  return code;
}
for (const role of ["team", "coach"]) {
  const email = role + "@replay.local";
  if (!sql("SELECT id FROM users WHERE email=?").get(email)) {
    const password = random().slice(0, 24);
    await add(email, password, role);
    appendFileSync(dir + "/staff.txt", email + " " + password + "\n", {
      mode: 0o600,
    });
  }
}
const app = express();
app.disable("x-powered-by");
if (process.env.RAILWAY_ENVIRONMENT) app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.set({
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' https://distribution.faceit-cdn.net https://assets.faceit-cdn.net https://avatars.steamstatic.com https://avatars.akamai.steamstatic.com https://avatars.fastly.steamstatic.com https://avatars.cloudflare.steamstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  if (counter && req.path === "/metrika.html") {
    res.set("Content-Security-Policy",
      "default-src 'none'; script-src 'self' https://mc.yandex.ru; connect-src https://mc.yandex.ru https://mc.yandex.com https://*.mc.yandex.ru; img-src https://mc.yandex.ru https://mc.yandex.com; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
  }
  next();
});
app.get("/health", (req, res) => res.send("ok"));
app.use(express.static("public"));
app.use(
  "/font",
  express.static("node_modules/@fontsource/oswald/files"),
  express.static("node_modules/@fontsource-variable/manrope/files"),
);
const save = (o) =>
  sql("INSERT OR REPLACE INTO orders VALUES(?,?)").run(o.id, JSON.stringify(o));
function verifiedCoaches() {
  return new Set(
    sql("SELECT id FROM users WHERE role='coach' AND proof IS NOT NULL")
      .all()
      .map((c) => c.id),
  );
}
function orders(verified = verifiedCoaches()) {
  const now = Date.now();
  const all = sql("SELECT body FROM orders ORDER BY rowid DESC")
    .all()
    .map(({ body }) => JSON.parse(body));
  const changed = new Set(all.filter((o) => sweep(o, now)));
  for (const o of schedule(all, (id) => verified.has(id))) changed.add(o);
  for (const o of changed) save(o);
  return all;
}
function clean() {
  for (const [state, flow] of pendingLogins)
    if (flow.expires <= Date.now()) pendingLogins.delete(state);
  sql("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  orders();
}

app.use("/api", express.json({ limit: "16kb" }), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method === "POST")
    check(
      req.is("application/json") &&
        (!req.headers.origin ||
          req.headers.origin ===
            (prod ? "https" : "http") + "://" + req.headers.host),
      "Запрос отклонён",
      403,
    );
  req.token = createHash("sha256")
    .update(req.headers.cookie?.match(/(?:^|; *)sid=([a-f0-9]{64})/)?.[1] || "")
    .digest("hex");
  next();
});
db.exec(`CREATE TABLE IF NOT EXISTS identities(
 provider TEXT NOT NULL, subject TEXT NOT NULL, uid INTEGER NOT NULL,
 profile TEXT NOT NULL, PRIMARY KEY(provider,subject), UNIQUE(uid,provider))`);
metrics.publicRoutes(app);
const pendingLogins = new Map();
const faceitReady = Boolean(
  process.env.FACEIT_CLIENT_ID && process.env.FACEIT_CLIENT_SECRET,
);
const steamEndpoint = "https://steamcommunity.com/openid/login";
const ns = "http://specs.openid.net/auth/2.0";
let faceitConfig;
async function config() {
  if (!faceitReady) throw Error("unconfigured");
  return (faceitConfig ??= await oidc.discovery(
    new URL("https://api.faceit.com/auth"),
    process.env.FACEIT_CLIENT_ID,
    {},
    oidc.ClientSecretBasic(process.env.FACEIT_CLIENT_SECRET),
  ));
}
function currentSession(req) {
  return sql("SELECT uid FROM sessions WHERE token=? AND expires>?").get(
    req.token,
    Date.now(),
  )?.uid;
}
function session(res, id) {
  const token = random();
  sql("INSERT INTO sessions VALUES(?,?,?)").run(
    digest(token),
    id,
    Date.now() + 7 * day,
  );
  res.cookie("sid", token, {
    httpOnly: true,
    secure: prod,
    sameSite: "lax",
    maxAge: 7 * day,
  });
}
function siteOrigin(req) {
  const host = req.headers.host;
  const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
  const configuredOrigin = process.env.PUBLIC_ORIGIN ||
    (railwayDomain && "https://" + railwayDomain);
  if (configuredOrigin) {
    const url = new URL(configuredOrigin);
    check(
      url.host === host && (!prod || url.protocol === "https:"),
      "Откройте основной адрес сайта",
    );
    return url.origin;
  }
  check(
    !prod && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host),
    "Настройте PUBLIC_ORIGIN",
  );
  return "http://" + host;
}
const loginLimit = rateLimit({
  windowMs: 600000,
  limit: 30,
  message: { error: "Повторите через 10 минут" },
});
app.get("/api/providers", (_req, res) => res.json({ faceit: faceitReady }));
app.post("/api/auth/:provider/start", loginLimit, async (req, res) => {
  const { provider } = req.params;
  check(["faceit", "steam"].includes(provider), "Неверный сервис");
  check(provider !== "faceit" || faceitReady, "Вход FACEIT пока не настроен");
  const uid = currentSession(req);
  check(req.body.link ? !!uid : !uid, "Сессия изменилась. Обновите страницу.");
  const origin = siteOrigin(req),
    state = random(),
    browser = random();
  const callback = origin + "/api/auth/" + provider + "/callback";
  const flow = {
    provider,
    uid,
    origin,
    session: req.token,
    browser: digest(browser),
    expires: Date.now() + 600000,
    callback,
    order: req.body.order === true,
  };
  let url;
  if (provider === "steam") {
    flow.callback += "?state=" + state;
    url = new URL(steamEndpoint);
    url.search = new URLSearchParams({
      "openid.ns": ns,
      "openid.mode": "checkid_setup",
      "openid.return_to": flow.callback,
      "openid.realm": origin + "/",
      "openid.claimed_id": ns + "/identifier_select",
      "openid.identity": ns + "/identifier_select",
    });
  } else {
    flow.verifier = oidc.randomPKCECodeVerifier();
    flow.nonce = oidc.randomNonce();
    url = oidc.buildAuthorizationUrl(await config(), {
      response_type: "code",
      redirect_uri: callback,
      scope: "openid profile",
      state,
      nonce: flow.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
      code_challenge_method: "S256",
    });
  }
  pendingLogins.set(state, flow);
  res.cookie("login_flow", browser, {
    httpOnly: true,
    secure: prod,
    sameSite: "lax",
    maxAge: 600000,
    path: "/api/auth",
  });
  res.json({ url: url.href });
});
async function steamIdentity(url, flow) {
  const params = url.searchParams;
  const get = (k) => params.get("openid." + k);
  const subject = get("claimed_id")?.match(
    /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/,
  )?.[1];
  const signed = get("signed")?.split(",") || [];
  const required = [
    "op_endpoint",
    "claimed_id",
    "identity",
    "return_to",
    "response_nonce",
    "assoc_handle",
  ];
  if (
    !subject ||
    get("identity") !== get("claimed_id") ||
    get("ns") !== ns ||
    get("mode") !== "id_res" ||
    get("op_endpoint") !== steamEndpoint ||
    get("return_to") !== flow.callback ||
    !required.every((k) => signed.includes(k) && get(k))
  )
    throw Error("steam");
  const proof = new URLSearchParams();
  for (const [k, v] of params)
    if (k.startsWith("openid.")) {
      if (proof.has(k)) throw Error("duplicate");
      proof.set(k, v);
    }
  proof.set("openid.mode", "check_authentication");
  const response = await fetch(steamEndpoint, {
    method: "POST",
    body: proof,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || !/^is_valid:true\r?$/m.test(await response.text()))
    throw Error("steam");
  return steamProfile(subject);
}
async function steamProfile(subject) {
  const profile = { subject, nickname: "Steam · " + subject.slice(-6) };
  if (process.env.STEAM_API_KEY) {
    const read = async (path, args) => {
      const search = new URLSearchParams({
        key: process.env.STEAM_API_KEY,
        ...args,
      });
      const r = await fetch(
        "https://api.steampowered.com/" + path + "/?" + search,
        { signal: AbortSignal.timeout(5000), redirect: "error" },
      );
      if (r.ok) return (await r.json()).response;
    };
    const [summary, games] = await Promise.allSettled([
      read("ISteamUser/GetPlayerSummaries/v2", { steamids: subject }),
      read("IPlayerService/GetOwnedGames/v1", {
        steamid: subject,
        include_played_free_games: "1",
        "appids_filter[0]": "730",
      }),
    ]);
    const user = summary.value?.players?.[0];
    if (user?.steamid === subject) {
      profile.nickname = user.personaname || profile.nickname;
      profile.avatar = user.avatarfull;
    }
    const minutes = games.value?.games?.find(
      (g) => g.appid === 730,
    )?.playtime_forever;
    if (Number.isFinite(minutes)) profile.hours = Math.floor(minutes / 60);
  }
  return profile;
}
async function faceitIdentity(url, flow) {
  const client = await config();
  const tokens = await oidc.authorizationCodeGrant(client, url, {
    pkceCodeVerifier: flow.verifier,
    expectedState: url.searchParams.get("state"),
    expectedNonce: flow.nonce,
    idTokenExpected: true,
  });
  const subject = tokens.claims()?.sub;
  if (!subject) throw Error("faceit");
  const info = await oidc.fetchUserInfo(client, tokens.access_token, subject);
  const profile = {
    subject,
    nickname: info.nickname || info.preferred_username || "FACEIT",
    avatar: info.picture,
  };
  if (process.env.FACEIT_API_KEY) {
    try {
      const response = await fetch(
        "https://open.faceit.com/data/v4/players/" +
          encodeURIComponent(subject),
        {
          headers: { Authorization: "Bearer " + process.env.FACEIT_API_KEY },
          signal: AbortSignal.timeout(4500),
          redirect: "error",
        },
      );
      if (response.ok) {
        const p = await response.json();
        if (p.player_id === subject)
          Object.assign(profile, {
            nickname: p.nickname || profile.nickname,
            avatar: p.avatar || profile.avatar,
            level: p.games?.cs2?.skill_level,
            elo: p.games?.cs2?.faceit_elo,
          });
      }
    } catch {
      /* The verified identity remains usable when statistics are offline. */
    }
  }
  return profile;
}
function saveIdentity(provider, profile, uid) {
  const existing = sql(
    "SELECT uid FROM identities WHERE provider=? AND subject=?",
  ).get(provider, profile.subject);
  const attached =
    uid &&
    sql("SELECT subject FROM identities WHERE uid=? AND provider=?").get(
      uid,
      provider,
    );
  if (
    (uid && existing && existing.uid !== uid) ||
    (attached && attached.subject !== profile.subject)
  )
    throw Error("conflict");
  db.exec("BEGIN IMMEDIATE");
  try {
    const id =
      uid ||
      existing?.uid ||
      sql("INSERT INTO users(role) VALUES('player')").run().lastInsertRowid;
    sql(
      "INSERT INTO identities VALUES(?,?,?,?) ON CONFLICT(provider,subject) DO UPDATE SET profile=excluded.profile",
    ).run(provider, profile.subject, id, JSON.stringify(profile));
    db.exec("COMMIT");
    return {id,created:!uid && !existing};
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
app.get("/api/auth/:provider/callback", async (req, res) => {
  const fail = (reason) => res.redirect("/?authError=" + reason);
  try {
    const origin = siteOrigin(req);
    const url = new URL(origin + req.originalUrl);
    const state = url.searchParams.get("state");
    const flow = pendingLogins.get(state);
    const cookie = req.headers.cookie?.match(
      /(?:^|; *)login_flow=([a-f0-9]{64})/,
    )?.[1];
    if (
      !flow ||
      flow.expires < Date.now() ||
      flow.provider !== req.params.provider ||
      flow.origin !== origin ||
      !cookie ||
      flow.browser !== digest(cookie) ||
      flow.session !== req.token ||
      currentSession(req) !== flow.uid
    )
      return fail("expired");
    pendingLogins.delete(state);
    res.clearCookie("login_flow", { path: "/api/auth" });
    if (
      url.searchParams.has("error") ||
      url.searchParams.get("openid.mode") === "cancel"
    )
      return fail("cancel");
    const profile = await (
      flow.provider === "steam" ? steamIdentity : faceitIdentity
    )(url, flow);
    if (currentSession(req) !== flow.uid) return fail("expired");
    const {id,created} = saveIdentity(flow.provider, profile, flow.uid);
    if (created && metrics.player(req,id,"signup") && counter)
      res.cookie("replay_signup",String(id),{httpOnly:true,secure:prod,sameSite:"lax",maxAge:60000});
    if (!flow.uid) session(res, id);
    res.redirect(
      "/#" + (flow.uid ? "settings" : flow.order ? "new" : "orders"),
    );
  } catch (e) {
    return fail(e.message === "conflict" ? "conflict" : "failed");
  }
});

clean();
setInterval(clean, 60000).unref();
app.post(
  ["/api/login", "/api/register"],
  rateLimit({
    windowMs: 600000,
    limit: 25,
    message: { error: "Слишком много попыток. Попробуйте через 10 минут." },
  }),
  async (req, res) => {
    const email = String(req.body.email).trim().toLowerCase(),
      p = req.body.password;
    check(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200,
      "Проверьте почту",
    );
    check(
      typeof p === "string" && p.length >= 10 && p.length <= 128,
      "Пароль от 10 до 128 символов",
    );
    let id;
    if (req.path.endsWith("register")) id = await add(email, p, "player");
    else {
      const u = sql("SELECT * FROM users WHERE email=?").get(email);
      const key = await hash(p, u?.salt || random());
      check(u && timingSafeEqual(key, u.hash), "Проверьте почту и пароль", 401);
      id = u.id;
    }
    session(res, id);
    if (req.path.endsWith("register") && metrics.player(req,id,"signup") && counter)
      res.set("X-Replay-Goal","signup");
    res.json({
      ok: true,
      code: req.path.endsWith("register") ? issueCode(id) : undefined,
    });
  },
);
app.post(
  "/api/reset",
  rateLimit({
    windowMs: 600000,
    limit: 12,
    message: { error: "Повторите через 10 минут" },
  }),
  async (req, res) => {
    const { email, code, password } = req.body;
    check(
      typeof password === "string" &&
        password.length >= 10 &&
        password.length <= 128,
      "Пароль от 10 до 128 символов",
    );
    const token = digest(String(code).trim());
    const user = sql(
      "SELECT uid FROM recovery JOIN users ON uid=users.id WHERE digest=? AND email=?",
    ).get(token, String(email).trim().toLowerCase());
    check(user, "Проверьте почту и резервный код");
    const salt = random();
    const key = await hash(password, salt);
    db.exec("BEGIN IMMEDIATE");
    try {
      check(
        sql("DELETE FROM recovery WHERE digest=? AND uid=?").run(
          token,
          user.uid,
        ).changes,
        "Код уже использован",
      );
      sql("UPDATE users SET salt=?,hash=? WHERE id=?").run(salt, key, user.uid);
      sql("DELETE FROM sessions WHERE uid=?").run(user.uid);
      const nextCode = issueCode(user.uid);
      db.exec("COMMIT");
      res.json({ code: nextCode });
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
);
app.post("/api/logout", (req, res) => {
  sql("DELETE FROM sessions WHERE token=?").run(req.token);
  res.clearCookie("sid").json({});
});
app.use("/api", (req, res, next) => {
  req.user = sql(
    "SELECT id,email,role,proof FROM users JOIN sessions ON users.id=sessions.uid WHERE token=? AND expires>?",
  ).get(req.token, Date.now());
  if (!req.user && req.path === "/me" && req.method === "GET")
    return res.json(null);
  check(req.user, "Войдите в аккаунт", 401);
  next();
});
app.post("/api/profile/steam", loginLimit, async (req, res) => {
  const uid = req.user.id;
  const row = sql("SELECT subject FROM identities WHERE uid=? AND provider='steam'").get(uid);
  check(row, "Сначала привяжи Steam");
  const profile = await steamProfile(row.subject);
  check(profile.avatar || profile.hours != null, "Не удалось обновить профиль Steam. Повтори позже.", 503);
  check(currentSession(req) === uid, "Войди повторно", 401);
  sql("UPDATE identities SET profile=? WHERE uid=? AND provider='steam' AND subject=?").run(JSON.stringify(profile),uid,row.subject);
  res.json({ok:true});
});
app.post(
  "/api/code",
  rateLimit({
    windowMs: 600000,
    limit: 12,
    message: { error: "Повторите через 10 минут" },
  }),
  async (req, res) => {
    const user = sql("SELECT salt,hash FROM users WHERE id=?").get(req.user.id);
    check(user.hash, "Войдите через игровой профиль");
    const key = await hash(String(req.body.password), user.salt);
    check(
      timingSafeEqual(key, user.hash) &&
        sql("SELECT 1 FROM sessions WHERE token=?").get(req.token),
      "Проверьте пароль",
    );
    res.json({ code: issueCode(req.user.id) });
  },
);
app.post("/api/revoke", (req, res) => {
  check(req.user.role === "team", "Нет доступа", 403);
  const id = Number(req.body.id);
  check(
    sql("UPDATE users SET proof=NULL WHERE role='coach' AND id=?").run(id)
      .changes,
    "Тренер не найден",
  );
  orders();
  res.json({});
});
function coachProfile(proof) {
  if (!proof) return null;
  const { faceit, steam, hours, level, avatar, elo, nickname } =
    JSON.parse(proof);
  return {
    faceit,
    steam,
    hours,
    level,
    avatar,
    elo,
    nickname: nickname || faceit.split("/").filter(Boolean).at(-1),
  };
}
async function loadFaceit(faceit) {
  if (!process.env.FACEIT_API_KEY) return {};
  const nickname = faceit.split("/").filter(Boolean).at(-1);
  try {
    const response = await fetch(
      "https://open.faceit.com/data/v4/players?nickname=" +
        encodeURIComponent(nickname),
      {
        headers: { Authorization: "Bearer " + process.env.FACEIT_API_KEY },
        signal: AbortSignal.timeout(4500),
      },
    );
    if (!response.ok) return {};
    const player = await response.json();
    if (player.nickname?.toLowerCase() !== nickname.toLowerCase()) return {};
    const avatar = /^https:\/\/(distribution|assets)\.faceit-cdn\.net\//.test(
      player.avatar,
    )
      ? player.avatar
      : "";
    return {
      nickname: player.nickname,
      avatar,
      elo: player.games?.cs2?.faceit_elo,
    };
  } catch {
    return {};
  }
}
app.post("/api/verify", async (req, res) => {
  check(req.user.role === "team", "Нет доступа", 403);
  const { id, steam, faceit, hours, level } = req.body;
  check(
    /^https:\/\/steamcommunity\.com\/(id|profiles)\/[\w-]+\/?$/.test(steam) &&
      /^https:\/\/(www\.)?faceit\.com\/([a-z]{2}\/)?players\/[\w-]+\/?$/i.test(
        faceit,
      ),
    "Проверьте ссылки Steam и FACEIT",
  );
  check(
    Number.isFinite(+hours) && +hours >= 4000 && +level === 10,
    "Нужно 4 000 часов и FACEIT 10",
  );
  const before = sql("SELECT proof FROM users WHERE role='coach' AND id=?").get(
    +id,
  );
  check(before, "Тренер не найден");
  const extra = await loadFaceit(faceit);
  check(
    sql(
      "UPDATE users SET proof=? WHERE role='coach' AND id=? AND proof IS ?",
    ).run(
      JSON.stringify({ steam, faceit, hours, level, ...extra, at: Date.now() }),
      +id,
      before.proof,
    ).changes,
    "Допуск изменился. Обновите страницу",
  );
  res.json({});
});
app.get("/api/analytics/summary", (req,res) => {
  check(req.user.role === "team", "Только для команды", 403);
  res.json(metrics.totals());
});
app.get("/api/me", (req, res) => {
  const { id, role } = req.user,
    team = role === "team";
  const profiles = new Map(
    sql("SELECT id,proof FROM users WHERE role='coach' AND proof IS NOT NULL")
      .all()
      .map((c) => [c.id, coachProfile(c.proof)]),
  );
  const all = orders(profiles);
  const busy = occupiedCoaches(all);
  const visible = all
      .filter(
        (o) =>
          team ||
          (role === "player"
            ? o.owner === id
            : req.user.proof && o.coach === id && o.paid && o.source),
      );
  if (role === "player") {
    metrics.player(req, id, "session_start");
    if (counter && req.headers.cookie?.match(/(?:^|; *)replay_signup=(\d+)/)?.[1] === String(id)) {
      res.clearCookie("replay_signup");
      res.set("X-Replay-Goal","signup");
    }
    if (visible.some((o) => o.state === "delivered") && metrics.player(req,id,"activation") && counter)
      res.set("X-Replay-Goal","activation");
  }
  res.json({
    user: req.user,
    identities: sql("SELECT provider,profile FROM identities WHERE uid=?")
      .all(id)
      .map((row) => ({ provider: row.provider, ...JSON.parse(row.profile) })),
    faceitEnabled: Boolean(process.env.FACEIT_API_KEY),
    coaches: team
      ? sql("SELECT id,email,proof FROM users WHERE role='coach'")
          .all()
          .map((c) => ({ ...c, busy: busy.has(c.id) }))
      : [],
    orders: visible.map((o) => ({
        ...o,
        trainer: profiles.get(o.coach),
        canExtend: ["blocked", "repairLate"].includes(o.state)
          ? profiles.has(o.coach) && !busy.has(o.coach)
          : undefined,
      })),
  });
});
app.post("/api/orders", (req, res) => {
  check(req.user.role === "player", "Только для игроков", 403);
  check(
    orders().filter((o) => o.owner === req.user.id && o.source).length < 10,
    "Лимит активных заявок",
    409,
  );
  const order = create(req.user.id, req.body);
  save(order);
  metrics.player(req, req.user.id, "order_created", order.id);
  res.json({ id: order.id });
});
// All reads and writes in a transition run synchronously on one Node instance.
app.post("/api/orders/:id", (req, res) => {
  const verified = verifiedCoaches();
  const all = orders(verified),
    o = all.find((x) => x.id === req.params.id);
  check(o, "Заказ не найден", 404);
  check(req.user.role !== "coach" || req.user.proof, "Допуск отозван", 403);
  change(o, req.user, req.body, all, (id) => verified.has(id), Date.now());
  save(o);
  res.json({});
});
app.use((err, req, res, next) => {
  if (!err.status) console.error(err.code || err.name);
  res
    .status(err.status || 500)
    .json({ error: err.public || "Не удалось выполнить запрос" });
});
app.listen(process.env.PORT || 3000, prod ? "0.0.0.0" : "127.0.0.1", () =>
  console.log("REPLAY ready"),
);
