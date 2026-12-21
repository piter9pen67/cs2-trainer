const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  view = $("#view"),
  error = $("#error");
let selected = "",
  query = "",
  filter = "",
  page = 0;
let data,
  ordering = false;
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const time = (n) =>
  new Date(n).toLocaleString("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Moscow",
  }) + " МСК";
const btn = (act, t) =>
  '<button type="button" data-act="' + act + '">' + t + "</button>";
const link = (url, t) =>
  '<a href="' +
  esc(url) +
  '" target="_blank" rel="noopener noreferrer">' +
  t +
  " ↗</a>";
const field = (name, t, type = "text", value = "") =>
  "<label>" +
  t +
  '<input required name="' +
  name +
  '" type="' +
  type +
  '" maxlength="500" value="' +
  esc(value) +
  '"></label>';
const tick = (name, t) =>
  '<label><input type="checkbox" required name="' +
  name +
  '">' +
  t +
  "</label>";
const form = (act, body, title, id = "") =>
  '<form novalidate data-action="' +
  act +
  '" data-id="' +
  id +
  '">' +
  body +
  '<button class="primary">' +
  title +
  "</button></form>";
const terms =
  "<p>" +
  $("#terms").textContent +
  "</p><p>" +
  $("#storage").textContent +
  "</p>";
const names = { player: "Игрок", team: "Команда", coach: "Тренер" };
const states = {
  pending: "На проверке",
  revise: "Нужно исправить",
  offer: "Тренер зарезервирован",
  paid: "В работе",
  blocked: "Нужно решение",
  repair: "На исправлении",
  repairQueued: "В очереди на исправление",
  cancelled: "Заявка отменена",
  repairLate: "Срок исправления истёк",
  delivered: "Разбор готов",
  refunded: "790 ₽ возвращены • тест",
  expired: "Срок хранения истёк",
};
async function api(path, body) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const j = await r.json();
  if (r.status === 401 && path === "me") return null;
  if (!r.ok) throw Error(j.error || "Повторите попытку");
  const goal = r.headers.get("X-Replay-Goal");
  if (goal) document.dispatchEvent(new CustomEvent("replay:goal", {detail:goal}));
  return j;
}
async function refresh() {
  data = await api("me");
  badge();
}
function show(title, html) {
  error.textContent = "";
  view.innerHTML = "<h2>" + title + "</h2>" + html;
  if (!dialog.open) dialog.showModal();
  const password = view.querySelector("input[type=password]");
  if (password) {
    password.autocomplete = ["login", "code"].includes(
      password.form.dataset.action,
    )
      ? "current-password"
      : "new-password";
    password.insertAdjacentHTML(
      "afterend",
      '<button type="button" class="eye" aria-label="Показать пароль" data-act="eye"><svg viewBox="0 0 24 24"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>',
    );
  }
  dialog.scrollTop = 0;
}
dialog.onclose = () => {
  if (dialog.open) return;
  ordering = false;
  view.replaceChildren();
};
let providers = { faceit: false };
function gameButton(provider, label) {
  const unavailable = provider === "faceit" && !providers.faceit;
  return (
    '<button type="button" class="game-login ' +
    provider +
    '" data-act="game-' +
    provider +
    '" ' +
    (unavailable ? "disabled" : "") +
    ">" +
    label +
    (unavailable ? " · пока недоступно" : "") +
    "</button>"
  );
}
function accounts() {
  return (
    '<article class="connections"><h3>Игровые профили</h3><p>Связанный профиль можно использовать для входа в этот кабинет.</p>' +
    ["steam", "faceit"]
      .map((provider) => {
        const name = provider === "steam" ? "Steam" : "FACEIT";
        const profile = data.identities.find((p) => p.provider === provider);
        if (!profile) return gameButton(provider, "Привязать " + name);
        const stats =
          provider === "steam"
            ? profile.hours != null
              ? profile.hours + " ч в CS2"
              : "SteamID " + profile.subject
            : [
                profile.level ? "Уровень " + profile.level : "",
                profile.elo ? profile.elo + " Elo" : "",
              ]
                .filter(Boolean)
                .join(" · ");
        return (
          '<div class="trainer"><span class="avatar">' +
          esc(profile.nickname.slice(0, 2).toUpperCase()) +
          (profile.avatar
            ? '<img alt="" src="' + esc(profile.avatar) + '">'
            : "") +
          "</span><div><strong>" +
          esc(profile.nickname) +
          "</strong><small>" +
          name +
          " · привязан</small><small>" +
          esc(stats) +
          "</small></div></div>" +
          (provider === "steam" ? btn("sync-steam","Обновить данные Steam") : gameButton(provider, "Обновить данные " + name))
        );
      })
      .join("") +
    "</article>"
  );
}
function auth(reg) {
  show(
    reg ? "Новый игрок" : "Вход в кабинет",
    '<div class="game-options">' +
      gameButton("steam", "Продолжить со Steam") +
      gameButton("faceit", "Продолжить с FACEIT") +
      '</div><small>При первом входе создадим кабинет. Уже есть заказы? Войди привычным способом и привяжи профиль в настройках.</small><div class="divider">или по почте</div>' +
      form(
        reg ? "register" : "login",
        field("email", "Почта", "email") +
          field("password", "Пароль • от 10 символов", "password"),
        reg ? "Зарегистрироваться" : "Войти",
      ) +
      btn(
        reg ? "login" : "register",
        reg ? "Уже есть аккаунт? Войти" : "Создать аккаунт игрока",
      ) +
      (reg ? "" : btn("forgot", "Забыли пароль?")),
  );
}
const examples = [
  [
    "Дворец",
    "Напарника уже сняли в проёме, а ты остался на линии огня. Сделай шаг влево за стену и только потом доставай гранату.",
  ],
  [
    "Коннектор",
    "После вспышки ты снова смотришь в прицел с открытой позиции. Сначала отойди за стену слева и дождись, пока вернётся видимость.",
  ],
  [
    "Точка A",
    "После очереди ты сместился вправо за ящик. Теперь достаточно следить за краем дыма, и прицел уже на месте.",
  ],
];
const sample =
  "<h3>Как использовать укрытия на Mirage?</h3><small>Три эпизода с голосовыми комментариями</small>" +
  '<div class="player"><video controls playsinline preload="metadata" aria-label="' +
  examples[0][0] +
  '" src="/round1.mp4"></video><div class="rounds">' +
  examples
    .map(
      ([r], i) =>
        '<button type="button" aria-pressed="' +
        (i === 0) +
        '" data-act="round-' +
        i +
        '">' +
        r +
        "</button>",
    )
    .join("") +
  "</div><p>" +
  examples[0][1] +
  "</p></div>" +
  "<h3>Упражнение на 5 матчей</h3><p>После первой очереди сместись за ближайшее укрытие. После каждого матча пересмотри один такой момент и проверь, сколько углов тебе пришлось контролировать.</p>";
function draftKey(id) {
  return "draft:" + data.user.id + ":" + (id || "new");
}
function request(o) {
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem(draftKey(o?.id)));
  } catch {}
  if (draft) o = { ...o, ...draft, id: o?.id };
  return (
    "<p>Положи запись одного матча от первого лица в отдельную папку без личных файлов. Открой просмотр по ссылке для команды и тренера.</p>" +
    link("https://drive.google.com/drive/my-drive", "Открыть Google Диск") +
    form(
      o?.id ? "edit" : "orders",
      field("source", "Ссылка на папку Google Диска", "url", o?.source) +
        '<label>Один вопрос о матче<textarea required minlength="5" maxlength="500" name="question" placeholder="Почему я часто выхожу без поддержки?">' +
        esc(o?.question) +
        "</textarea></label><small>Сначала проверим запись. Оплата тестовая, деньги не списываются.</small>",
      o?.id ? "Отправить повторно" : "Отправить на проверку",
      o?.id,
    ) +
    '<small class="draft">' +
    (draft ? "Черновик восстановлен" : "") +
    "</small>"
  );
}
function verify(c) {
  const info = JSON.parse(c.proof || "{}");
  const id = '<input type="hidden" name="id" value="' + c.id + '">';
  return (
    "<details><summary>" +
    esc(c.email) +
    (c.proof ? " · допущен" : " · без допуска") +
    "</summary>" +
    form(
      "verify",
      id +
        field("steam", "Профиль Steam", "url", info.steam) +
        field("faceit", "Профиль FACEIT", "url", info.faceit) +
        field("hours", "Часы в Counter-Strike", "number", info.hours) +
        field("level", "Уровень FACEIT", "number", info.level),
      c.proof ? "Сохранить проверку" : "Подтвердить проверку",
    ) +
    (c.proof ? form("revoke", id, "Отозвать допуск") : "") +
    "</details>"
  );
}
function card(o) {
  const role = data.user.role,
    player = role === "player",
    coach = role === "coach",
    s = o.state;
  const act = (a, f, t) => form(a, f, t, o.id);
  let html =
    '<div class="status ' +
    s +
    '">' +
    states[s] +
    "</div><small>№ " +
    o.id.slice(0, 8) +
    " · " +
    time(o.created) +
    "</small><strong>" +
    esc(o.question) +
    "</strong>" +
    progress(o) +
    trainer(o.trainer);
  if (s === "pending" && player)
    html +=
      '<p class="success">Заявка отправлена. Команда проверит запись и подберёт тренера. Когда появится предложение, увидишь уведомление в кабинете.</p>';
  if (o.source) html += "<br>" + link(o.source, "Запись матча");
  if (o.reason) html += "<p>" + esc(o.reason) + "</p>";
  if (o.paid)
    html += "<small>Тестовая оплата 790 ₽ · " + time(o.paid) + "</small>";
  if (s === "paid") html += "<p>Выдача до " + time(o.deadline) + "</p>";
  if (s === "repairQueued")
    html += "<p>Исправление начнётся, когда тренер станет доступен. Срок уже идёт.</p>";
  if (["repair", "repairQueued"].includes(s))
    html += "<p>Исправить до " + time(o.repairDeadline) + "</p>";
  if (["repairLate", "blocked"].includes(s) && player)
    html += o.canExtend
      ? act("extend", "", "Дать ещё 24 часа")
      : "<p>Тренер недоступен. Можно подождать или оформить возврат.</p>";
  if (o.folder)
    html +=
      "<h3>Три клипа с голосом</h3>" +
      link(o.folder, "Смотреть и скачать на Диске") +
      "<ol>" +
      o.clips.map((x) => "<li>" + esc(x) + "</li>").join("") +
      "</ol><h3>На 5 матчей</h3>" +
      o.exercise
        .map(
          (x, i) =>
            "<p><strong>" +
            ["Действие", "Ситуация", "Самопроверка"][i] +
            "</strong> · " +
            esc(x) +
            "</p>",
        )
        .join("") +
      "<small>" +
      (["repair", "repairQueued", "repairLate"].includes(s)
        ? "Хранение продлено до закрытия обращения"
        : "Скачать до " + time(o.until)) +
      "</small>";
  if (s === "pending" && role === "team") {
    const available = data.coaches.filter((c) => c.proof && !c.busy);
    html += available.length
      ? act(
          "offer",
          '<select name="coach" aria-label="Тренер">' +
            available
              .map(
                (c) =>
                  '<option value="' + c.id + '">' + esc(c.email) + "</option>",
              )
              .join("") +
            "</select>" +
            tick(
              "checked",
              "Запись доступна, вид от первого лица, один матч и один вопрос. Тренер готов.",
            ),
          "Зарезервировать тренера",
        )
      : "<p>Нет свободных тренеров с допуском.</p>";
    html += act(
      "reject",
      field("reason", "Что исправить в заявке?"),
      "Вернуть на проверку игроку",
    );
  }
  if (s === "revise" && player) html += request(o);
  if (s === "offer" && player)
    html +=
      "<p>Резерв до " +
      time(o.reserve) +
      "</p>" +
      terms +
      "<details><summary>Пример разбора</summary>" +
      sample +
      "</details>" +
      act(
        "pay",
        tick("accept", "Принимаю условия тестового заказа"),
        "Оплатить 790 ₽ без списания",
      );
  if (["pending", "revise", "offer"].includes(s) && player)
    html += act("cancel", "", "Отменить заявку");
  if (["paid", "blocked"].includes(s) && player)
    html += act("refund", "", "Отменить и вернуть 790 ₽");
  if (s === "paid" && !player)
    html +=
      "<details><summary>Не хватает эпизодов</summary>" +
      act("block", field("reason", "Причина"), "Сообщить игроку") +
      "</details>";
  if (s === "repair" && coach)
    html += "<p>Если заменили клип в той же папке, дайте ему новое имя и укажите его ниже.</p>";
  if (["paid", "repair"].includes(s) && coach)
    html += act(
      "release",
      field(
        "folder",
        "Отдельная папка результата на Google Диске",
        "url",
        o.folder,
      ) +
        [1, 2, 3]
          .map(
            (i) =>
              field("clip" + i, "Имя файла " + i, "text", o.clips?.[i - 1]) +
              tick("voice" + i, "В клипе есть мой голосовой ответ по эпизоду"),
          )
          .join("") +
        field("step", "Действие на пять игр", "text", o.exercise?.[0]) +
        field("situation", "Ситуация", "text", o.exercise?.[1]) +
        field("control", "Как проверить себя", "text", o.exercise?.[2]) +
        tick("confirmed", "Проверил доступ и три разных эпизода из матча"),
      "Утвердить и выдать",
    );
  if (s === "delivered" && player) {
    if (!o.feedback) {
      html +=
        '<p aria-live="polite">Сыграно матчей с упражнением · <span id="matches">' +
        (o.matches || 0) +
        "</span>/5</p>" +
        (o.matches === 5
          ? "<h3>Как прошло упражнение? Оставь отзыв</h3>"
          : act("match", "", "+ Отметить сыгранный матч"));
      if (o.matches === 5)
        html += act(
          "feedback",
          field("answer", "Что и когда ты пробовал?") +
            field("count", "В скольких матчах из пяти получилось?", "number") +
            field("example", "Опиши один эпизод"),
          "Отправить отзыв",
        );
    }
    html +=
      "<details><summary>Есть проблема с разбором</summary>" +
      act(
        "repair",
        field("reason", "Что нужно исправить?"),
        "Бесплатное исправление",
      ) +
      "</details>";
  }
  if (["delivered", "repair", "repairQueued", "repairLate"].includes(s) && player)
    html +=
      "<details><summary>Оформить возврат</summary>" +
      act("refund", field("reason", "Причина возврата"), "Вернуть 790 ₽") +
      "</details>";
  if (o.feedback)
    html +=
      "<p>Отзыв · " +
      o.feedback.count +
      "/5 · " +
      esc(o.feedback.answer) +
      " · " +
      esc(o.feedback.example) +
      "</p>";
  return "<article>" + html + "</article>";
}
function recovery(code, reset) {
  show(
    "Сохрани резервный код",
    "<p>Код понадобится для смены забытого пароля. Сохрани его в менеджере паролей. Он одноразовый и показывается только сейчас.</p><code>" +
      esc(code) +
      "</code>" +
      btn("copy", "Скопировать код") +
      btn(
        reset ? "login" : "continue",
        reset ? "Войти с новым паролем" : "Продолжить",
      ),
  );
}
function notice(o) {
  if (
    o.state === "delivered" &&
    !o.feedback &&
    data.user.role === "player" &&
    (o.matches === 5 || Date.now() >= o.issued + 3 * 86400000)
  )
    return o.matches === 5
      ? "Серия завершена. Оставь отзыв"
      : "Отметь сыгранные матчи. После пятого откроется отзыв";
  return states[o.state];
}
function key(o) {
  return "replay:seen:" + data.user.id + ":" + o.id;
}
// Earlier read receipts contained free-form rejection and refund reasons.
try {
  for (const k of Object.keys(localStorage))
    if (/^replay:\d+:[a-f0-9-]{36}$/.test(k)) localStorage.removeItem(k);
} catch {}
function version(o) {
  return [
    notice(o),
    o.issued,
    o.offered,
    o.deadline,
    o.repairDeadline,
    o.revised,
    o.feedback?.at,
  ].join("|");
}
function unseen(o) {
  return localStorage.getItem(key(o)) !== version(o);
}
function trainer(t) {
  if (!t) return "";
  const nick = t.nickname || t.faceit.split("/").filter(Boolean).at(-1);
  return (
    '<div class="trainer"><span class="avatar">' +
    esc(nick.slice(0, 2).toUpperCase()) +
    (t.avatar ? '<img alt="" src="' + esc(t.avatar) + '">' : "") +
    "</span><div><strong>" +
    esc(nick) +
    "</strong><small>FACEIT " +
    esc(t.level) +
    (t.elo ? " · " + esc(t.elo) + " Elo" : "") +
    " · " +
    esc(t.hours) +
    " ч</small>" +
    link(t.faceit, "FACEIT") +
    " " +
    link(t.steam, "Steam") +
    "</div></div>"
  );
}
document.addEventListener(
  "error",
  (e) => {
    if (e.target.matches?.(".avatar img")) e.target.remove();
  },
  true,
);
function progress(o) {
  const phase = {
    pending: 1,
    revise: 1,
    offer: 2,
    paid: 3,
    blocked: 3,
    delivered: 4,
    repair: 3,
    repairQueued: 3,
    repairLate: 3,
    expired: 4,
  }[o.state];
  if (!phase) return "";
  return (
    '<div class="track">' +
    ["Проверка", "Оплата", "Разбор", "Готово"]
      .map(
        (name, i) =>
          '<span class="' + (i < phase ? "lit" : "") + '">' + name + "</span>",
      )
      .join("") +
    "</div>"
  );
}
function due(o) {
  const info = {
    offer: ["Резерв до", o.reserve],
    paid: ["Выдача до", o.deadline],
    repair: ["Исправление до", o.repairDeadline],
    repairQueued: ["Исправление до", o.repairDeadline],
    delivered: ["Скачать до", o.until],
  }[o.state];
  return info ? info[0] + " " + time(info[1]) : "Создан " + time(o.created);
}
function badge() {
  const unread = data?.orders.filter(unseen) || [];
  $("#account").textContent = data ? "Кабинет" : "Войти";
  $("#bell").hidden = !data;
  $("#bell span").textContent = unread.length || "";
  $("#bell").setAttribute(
    "aria-label",
    unread.length ? "Уведомления · " + unread.length : "Уведомления",
  );
  if (!data) toggleInbox(false);
  $("#inbox").innerHTML =
    "<strong>Уведомления</strong>" +
    (unread
      .map((o) =>
        btn("open-" + o.id, esc(notice(o)) + " · № " + o.id.slice(0, 8)),
      )
      .join("") || "<p>Новых уведомлений нет</p>");
}
function listOrders() {
  const matching = data.orders.filter(
    (o) =>
      (!filter || (filter === "unread" ? unseen(o) : o.state === filter)) &&
      (o.id + " " + o.question)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(matching.length / 6));
  page = Math.max(0, Math.min(page, pages - 1));
  const html =
    matching
      .slice(page * 6, page * 6 + 6)
      .map(
        (o) =>
          '<button class="order" data-act="open-' +
          o.id +
          '"><span class="chip ' +
          o.state +
          '">' +
          (unseen(o) ? "● " : "") +
          esc(notice(o)) +
          "</span><small>№ " +
          o.id.slice(0, 8) +
          "</small><strong>" +
          esc(o.question) +
          '</strong><small><svg><use href="#clock"/></svg>' +
          due(o) +
          '</small><span class="go">Открыть →</span>' +
          progress(o) +
          "</button>",
      )
      .join("") ||
    "<p>" +
      (data.orders.length
        ? "По этим условиям ничего не найдено."
        : "Здесь появятся твои заказы.") +
      "</p>";
  const result =
    html +
    (pages > 1
      ? (page ? btn("prev", "← Назад") : "") +
        (page + 1) +
        " / " +
        pages +
        (page + 1 < pages ? btn("next", "Далее →") : "")
      : "");
  if ($("#orders").dataset.cache !== result) {
    $("#orders").innerHTML = result;
    $("#orders").dataset.cache = result;
  }
}
function go(path) {
  if (dialog.open) dialog.close();
  ordering = false;
  if (location.hash !== "#" + path) location.hash = path;
  else route();
}
function route() {
  const path = location.hash.slice(1);
  const inside = /^(orders|new|coaches|settings|order\/[^/]+)$/.test(path);
  $("#workspace").hidden = !inside || !data;
  $("main").hidden = $("footer").hidden = inside && !!data;
  document.body.classList.toggle("dashboard", inside && !!data);
  selected = "";
  if (!inside) {
    if (path === "how" || path === "faq")
      document.getElementById(path).scrollIntoView();
    $("#panel").replaceChildren();
    $("#side").replaceChildren();
    return;
  }
  if (!data) {
    $("#panel").replaceChildren();
    $("#side").replaceChildren();
    return auth(false);
  }
  const { user, orders, coaches } = data;
  const player = user.role === "player";
  $("#side").innerHTML =
    "<small>" +
    names[user.role] +
    "</small><strong>" +
    esc(data.identities[0]?.nickname || user.email) +
    "</strong>" +
    (player ? btn("new", "+ Новый разбор") : "") +
    btn("back", "Заказы") +
    (user.role === "team" ? btn("coaches", "Тренеры") : "") +
    btn("settings", "Настройки") +
    btn("logout", "Выйти");
  const active = $(
    "#side [data-act=" +
      ({ new: "new", coaches: "coaches", settings: "settings" }[path] ||
        "back") +
      "]",
  );
  active?.setAttribute("aria-current", "page");
  function panel(title, body) {
    $("#panel").innerHTML = "<h2>" + title + "</h2>" + body;
    window.scrollTo(0, 0);
  }
  if (path === "settings")
    return panel(
      "Настройки",
      accounts() +
        (user.email
          ? "<article>Восстановление пароля<p>Создай и сохрани одноразовый код на случай потери пароля.</p>" +
            btn("security", "Получить резервный код") +
            "</article>"
          : ""),
    );
  if (path === "coaches" && user.role === "team")
    return panel(
      "Тренеры",
      "<p>" +
        (data.faceitEnabled
          ? "При сохранении загружаем фото и Elo из FACEIT."
          : "Фото и Elo появятся после подключения FACEIT API.") +
        "</p>" +
        coaches
          .map((c) => trainer(JSON.parse(c.proof || "null")) + verify(c))
          .join(""),
    );
  if (path === "new" && player)
    return panel("Заявка на разбор", request() + btn("back", "← Мои заказы"));
  const order = orders.find((o) => "order/" + o.id === path);
  if (order) {
    selected = order.id;
    localStorage.setItem(key(order), version(order));
    badge();
    return panel(
      "Заказ",
      btn("back", "← Все заказы") + btn("refresh", "Обновить") + card(order),
    );
  }
  panel(
    player ? "Мои заказы" : "Заказы",
    '<div class="filters"><input id="query" type="search" aria-label="Поиск" placeholder="Номер или вопрос" value="' +
      esc(query) +
      '">' +
      '<select aria-label="Статус" id="filter"><option value="">Все статусы</option><option value="unread">Новые уведомления</option>' +
      Object.entries(states)
        .map(([v, t]) => '<option value="' + v + '">' + t + "</option>")
        .join("") +
      '</select></div><div id="orders"></div>',
  );
  $("#filter").value = filter;
  $("#query").oninput = (e) => {
    query = e.target.value;
    page = 0;
    listOrders();
  };
  $("#filter").onchange = (e) => {
    filter = e.target.value;
    page = 0;
    listOrders();
  };
  listOrders();
}
window.addEventListener("hashchange", route);
function enter() {
  go(ordering && data?.user.role === "player" ? "new" : "orders");
}
function toggleMenu(open) {
  $("#menu").setAttribute("aria-expanded", String(open));
  $("nav").classList.toggle("shown", open);
}
function toggleInbox(open) {
  $("#bell").setAttribute("aria-expanded", String(open));
  $("#inbox").hidden = !open;
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    toggleInbox(false);
    toggleMenu(false);
  }
});
document.addEventListener("click", async (e) => {
  toggleMenu(
    e.target.closest("#menu") && !$("nav").classList.contains("shown")
      ? true
      : false,
  );
  toggleInbox(e.target.closest("#bell") && $("#inbox").hidden ? true : false);
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  try {
    if (act === "sync-steam") {
      const button = e.target.closest("button");
      button.disabled = true;
      button.textContent = "Обновляем профиль…";
      try {
        await api("profile/steam",{});
        await refresh();
        return route();
      } finally {
        button.disabled = false;
        button.textContent = "Обновить данные Steam";
      }
    }
    if (act.startsWith("game-")) {
      const trigger = e.target.closest("button");
      trigger.disabled = true;
      try {
        const result = await api("auth/" + act.slice(5) + "/start", {
          link: !!data,
          order: ordering || location.hash === "#new",
        });
        location.assign(result.url);
      } catch (err) {
        trigger.disabled = false;
        throw err;
      }
      return;
    }
    if (act === "eye") {
      const input = view.querySelector("[name=password]");
      input.type = input.type === "password" ? "text" : "password";
      const eye = e.target.closest("button");
      eye.setAttribute(
        "aria-label",
        input.type === "password" ? "Показать пароль" : "Скрыть пароль",
      );
      eye.setAttribute("aria-pressed", String(input.type === "text"));
      return;
    }
    if (act === "copy") {
      try {
        await navigator.clipboard.writeText(
          view.querySelector("code").textContent,
        );
        e.target.textContent = "Скопировано";
      } catch {
        error.textContent = "Выдели код и скопируй вручную.";
      }
      return;
    }
    if (act.startsWith("round-")) {
      const player = e.target.closest(".player"),
        i = Number(act.slice(6)),
        video = player.querySelector("video");
      video.src = "/round" + (i + 1) + ".mp4";
      video.setAttribute("aria-label", examples[i][0]);
      player.querySelector("p").textContent = examples[i][1];
      player
        .querySelectorAll("button")
        .forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
      await video.play().catch(() => {});
      return;
    }
    if (act === "close") return dialog.close();
    if (act === "sample")
      return show("Пример разбора", sample + btn("new", "Заказать разбор →"));
    if (act === "forgot")
      return show(
        "Смена пароля",
        "<p>Введи одноразовый код, сохранённый при регистрации или в кабинете.</p>" +
          form(
            "reset",
            field("email", "Почта", "email") +
              field("code", "Резервный код") +
              field("password", "Новый пароль от 10 символов", "password"),
            "Сменить пароль",
          ) +
          btn("login", "Назад ко входу"),
      );
    if (act === "security")
      return show(
        "Резервный код",
        "<p>Старый код перестанет действовать.</p>" +
          form(
            "code",
            field("password", "Текущий пароль", "password"),
            "Получить новый код",
          ) +
          btn("back", "← Заказы"),
      );
    if (act === "coaches") return go("coaches");
    if (act === "prev" || act === "next") {
      page += act === "next" ? 1 : -1;
      return listOrders();
    }
    if (act === "back") return go("orders");
    if (act === "settings") return go("settings");
    if (act === "continue") {
      await refresh();
      return enter();
    }
    if (act === "register") return auth(true);
    if (act === "logout") {
      await api("logout", {});
      for (const k of Object.keys(sessionStorage))
        if (k.startsWith("draft:" + data.user.id + ":"))
          sessionStorage.removeItem(k);
      data = null;
      query = filter = "";
      page = 0;
      badge();
      return go("");
    }
    if (act === "new") ordering = true;
    await refresh();
    if (!data) return auth(act === "new");
    if (act.startsWith("open-")) return go("order/" + act.slice(5));
    if (act === "refresh") return route();
    enter();
  } catch (err) {
    if (!dialog.open) show("Ошибка", "");
    error.textContent = err.message;
  }
});
function fieldError(input, message) {
  input.setAttribute("aria-invalid", "true");
  const hint = document.createElement("small");
  hint.className = "invalid";
  hint.setAttribute("role", "alert");
  hint.textContent = message;
  input.closest("label").after(hint);
}
document.addEventListener("input", (e) => {
  const input = e.target,
    f = input.form;
  if (!f) return;
  input.removeAttribute("aria-invalid");
  const next = input.closest("label")?.nextElementSibling;
  if (next?.classList.contains("invalid")) next.remove();
  if (["orders", "edit"].includes(f.dataset.action)) {
    try {
      sessionStorage.setItem(
        draftKey(f.dataset.id),
        JSON.stringify(Object.fromEntries(new FormData(f))),
      );
      $(".draft").textContent = "Черновик сохранён в этой вкладке";
    } catch {
      $(".draft").textContent = "Не удалось сохранить черновик";
    }
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    { id, action } = f.dataset;
  if (f.getAttribute("aria-busy") === "true") return;
  f.querySelectorAll(".invalid").forEach((el) => el.remove());
  error.textContent = "";
  for (const input of f.querySelectorAll("[required]")) {
    input.removeAttribute("aria-invalid");
    let msg = "";
    if (input.validity.valueMissing || !input.value.trim())
      msg = input.type === "checkbox" ? "Подтверди этот пункт" : "Заполни поле";
    else if (!input.validity.valid)
      msg =
        input.type === "email"
          ? "Проверь адрес почты"
          : input.type === "url"
            ? "Введи полную ссылку"
            : "Проверь значение";
    else if (
      input.name === "password" &&
      (input.value.length < 10 || input.value.length > 128)
    )
      msg = "Пароль от 10 до 128 символов";
    else if (
      input.name === "question" &&
      (input.value.trim().length < 5 || input.value.split("?").length > 2)
    )
      msg = "Задай один вопрос, минимум 5 символов";
    else if (
      ["source", "folder"].includes(input.name) &&
      !/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[\w-]+(?:\?[\w=&%.-]+)?$/.test(
        input.value.trim(),
      )
    )
      msg = "Нужна ссылка на папку Google Диска";
    else if (input.name === "count" && !/^[0-5]$/.test(input.value))
      msg = "Укажи от 0 до 5 матчей";
    else if (input.name === "hours" && +input.value < 4000)
      msg = "Минимум 4 000 часов";
    else if (input.name === "level" && +input.value !== 10)
      msg = "Для допуска нужен уровень 10";
    if (msg) fieldError(input, msg);
  }
  const invalid = f.querySelector("[aria-invalid=true]");
  if (invalid) return invalid.focus();
  if (action === "cancel" && !confirm("Отменить заявку? Ссылка на запись будет удалена."))
    return;
  if (
    action === "refund" &&
    !confirm("Оформить тестовый возврат? Ссылки будут удалены.")
  )
    return;
  if (
    action === "revoke" &&
    !confirm("Отозвать допуск тренера? Резервы снимутся, работа по оплаченным заказам приостановится.")
  )
    return;
  const submit = f.querySelector(".primary");
  const body = Object.fromEntries(new FormData(f));
  for (const box of f.querySelectorAll('input[type="checkbox"]'))
    body[box.name] = box.checked;
  f.setAttribute("aria-busy", "true");
  submit.disabled = true;
  try {
    const result = await api(id ? "orders/" + id : action, { ...body, action });
    if (["orders", "edit", "cancel"].includes(action)) {
      try {
        sessionStorage.removeItem(draftKey(id));
      } catch {}
    }
    if (result.code) {
      recovery(result.code, action === "reset");
      await refresh();
      return;
    }
    await refresh();
    if (action === "login") {
      if (!ordering && location.hash.startsWith("#order/"))
        return go(location.hash.slice(1));
      return enter();
    }
    if (action === "orders") {
      query = filter = "";
      page = 0;
      return go("order/" + result.id);
    }
    if (action === "match" && selected === id) {
      const order = data?.orders.find((o) => o.id === id);
      if (order?.state === "delivered" && !order.feedback && order.matches < 5 && $("#matches")) {
        $("#matches").textContent = order.matches;
        return;
      }
    }
    const position = window.scrollY;
    route();
    if (selected === id && (action === "match" || action === "feedback"))
      window.scrollTo(0, position);
  } catch (err) {
    const hint = document.createElement("p");
    hint.className = "invalid";
    hint.setAttribute("role", "alert");
    hint.textContent = err.message;
    submit.before(hint);
  } finally {
    f.removeAttribute("aria-busy");
    submit.disabled = false;
  }
});
async function poll() {
  const old = data;
  if (!old) return;
  const latest = await api("me");
  if (data !== old) return;
  data = latest;
  badge();
  if (old.user.id !== data?.user.id) return route();
  if ($("#orders")) listOrders();
  if (selected) {
    const before = old.orders.find((o) => o.id === selected),
      after = data.orders.find((o) => o.id === selected);
    if (
      !after ||
      before?.state !== after.state ||
      before?.matches !== after.matches ||
      before?.feedback?.at !== after.feedback?.at ||
      before?.canExtend !== after.canExtend ||
      before?.trainer?.nickname !== after.trainer?.nickname
    )
      route();
  }
}
Promise.all([refresh(), api("providers")])
  .then(([, options]) => {
    providers = options;
    const problem = new URLSearchParams(location.search).get("authError");
    if (problem) {
      history.replaceState(null, "", "/" + (data ? "#settings" : ""));
      route();
      const reason = {
        conflict:
          "Этот профиль уже связан с другим кабинетом или здесь привязан другой профиль.",
        expired: "Запрос устарел. Повтори вход в той же вкладке.",
        cancel: "Вход отменён.",
      };
      show(
        "Вход в профиль",
        "<p>" +
          (reason[problem] ||
            "Не удалось подтвердить вход. Попробуй ещё раз.") +
          "</p>" +
          btn(data ? "settings" : "login", "Продолжить"),
      );
    } else route();
  })
  .catch(() =>
    show("Ошибка", "Не удалось загрузить кабинет. Обнови страницу."),
  );
setInterval(() => poll().catch(() => {}), 10000);
