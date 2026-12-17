import express from "express";
import { rateLimit } from "express-rate-limit";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, appendFileSync } from "node:fs";
import { create, change, sweep, check, day } from "./rules.js";

const dir = process.env.DATA_DIR || "data",
  prod = process.env.NODE_ENV === "production";
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(dir + "/reviews.db");
db.exec(
  "PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,role TEXT,salt TEXT,hash BLOB,proof TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER,expires INTEGER); CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,body TEXT)",
);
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
db.exec("CREATE TABLE IF NOT EXISTS recovery(uid INTEGER PRIMARY KEY, digest TEXT UNIQUE)");
const digest = value => createHash("sha256").update(value).digest("hex");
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
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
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
function orders() {
  return sql("SELECT body FROM orders ORDER BY rowid DESC")
    .all()
    .map(({ body }) => {
      const o = JSON.parse(body);
      if (sweep(o, Date.now())) save(o);
      return o;
    });
}
function clean() {
  sql("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  orders();
}
clean();
setInterval(clean, 60000).unref();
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
    const token = random();
    sql("INSERT INTO sessions VALUES(?,?,?)").run(
      createHash("sha256").update(token).digest("hex"),
      id,
      Date.now() + 7 * day,
    );
    res
      .cookie("sid", token, {
        httpOnly: true,
        secure: prod,
        sameSite: "lax",
        maxAge: 7 * day,
      })
      .json({ ok: true, code: req.path.endsWith("register") ? issueCode(id) : undefined });
  },
);
app.post("/api/reset", rateLimit({ windowMs: 600000, limit: 12, message: {error:"Повторите через 10 минут"} }), async (req,res) => {
  const {email,code,password} = req.body;
  check(typeof password === "string" && password.length >= 10 && password.length <= 128,"Пароль от 10 до 128 символов");
  const token = digest(String(code).trim());
  const user = sql("SELECT uid FROM recovery JOIN users ON uid=users.id WHERE digest=? AND email=?").get(token,String(email).trim().toLowerCase());
  check(user,"Проверьте почту и резервный код");
  const salt = random();
  const key = await hash(password,salt);
  db.exec("BEGIN IMMEDIATE");
  try {
    check(sql("DELETE FROM recovery WHERE digest=? AND uid=?").run(token,user.uid).changes,"Код уже использован");
    sql("UPDATE users SET salt=?,hash=? WHERE id=?").run(salt,key,user.uid);
    sql("DELETE FROM sessions WHERE uid=?").run(user.uid);
    const nextCode = issueCode(user.uid);
    db.exec("COMMIT");
    res.json({code:nextCode});
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
});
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
app.post("/api/code", rateLimit({windowMs:600000,limit:12,message:{error:"Повторите через 10 минут"}}), async (req,res) => {
  const user = sql("SELECT salt,hash FROM users WHERE id=?").get(req.user.id);
  const key = await hash(String(req.body.password),user.salt);
  check(timingSafeEqual(key,user.hash) && sql("SELECT 1 FROM sessions WHERE token=?").get(req.token),"Проверьте пароль");
  res.json({code:issueCode(req.user.id)});
});
app.post("/api/revoke", (req,res) => {
  check(req.user.role === "team","Нет доступа",403);
  const id = Number(req.body.id);
  const list = orders();
  check(sql("UPDATE users SET proof=NULL WHERE role='coach' AND id=?").run(id).changes,"Тренер не найден");
  for (const o of list.filter(o => o.coach === id)) {
    if (o.state === "offer") {
      Object.assign(o,{state:"pending",coach:null,reason:"Подбираем другого тренера"});
      save(o);
    }
  }
  res.json({});
});
app.post("/api/verify", (req, res) => {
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
  check(
    sql("UPDATE users SET proof=? WHERE role='coach' AND id=?").run(
      JSON.stringify({ steam, faceit, hours, level, at: Date.now() }),
      +id,
    ).changes,
    "Тренер не найден",
  );
  res.json({});
});
app.get("/api/me", (req, res) => {
  const { id, role } = req.user,
    team = role === "team";
  res.json({
    user: req.user,
    coaches: team
      ? sql("SELECT id,email,proof FROM users WHERE role='coach'").all()
      : [],
    orders: orders().filter(
      (o) =>
        team ||
        (role === "player"
          ? o.owner === id
          : req.user.proof && o.coach === id && o.paid && o.source),
    ),
  });
});
app.post("/api/orders", (req, res) => {
  check(req.user.role === "player", "Только для игроков", 403);
  check(
    orders().filter((o) => o.owner === req.user.id && o.source).length < 10,
    "Лимит активных заявок",
    409,
  );
  save(create(req.user.id, req.body));
  res.json({});
});
// All reads and writes in a transition run synchronously on one Node instance.
app.post("/api/orders/:id", (req, res) => {
  const all = orders(),
    o = all.find((x) => x.id === req.params.id);
  check(o, "Заказ не найден", 404);
  const verified = (id) =>
    sql(
      "SELECT id FROM users WHERE role='coach' AND proof IS NOT NULL AND id=?",
    ).get(id);
  check(req.user.role !== "coach" || req.user.proof, "Допуск отозван",403);
  change(o, req.user, req.body, all, verified, Date.now());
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
