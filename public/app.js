const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  view = $("#view"),
  error = $("#error");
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
  '<form data-action="' +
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
  return j;
}
async function refresh() {
  data = await api("me");
  $("#account").textContent = data ? "Кабинет" : "Войти";
}
function show(title, html) {
  window.speechSynthesis?.cancel();
  error.textContent = "";
  view.innerHTML = "<h2>" + title + "</h2>" + html;
  if (!dialog.open) dialog.showModal();
  const password = view.querySelector("input[type=password]");
  if (password)
    password.autocomplete =
      password.form.dataset.action === "login"
        ? "current-password"
        : "new-password";
  dialog.scrollTop = 0;
}
dialog.onclose = () => {
  ordering = false;
  window.speechSynthesis?.cancel();
};
function auth(reg) {
  show(
    reg ? "Новый игрок" : "Вход в кабинет",
    form(
      reg ? "register" : "login",
      field("email", "Почта", "email") +
        field("password", "Пароль • от 10 символов", "password"),
      reg ? "Зарегистрироваться" : "Войти",
    ) +
      btn(
        reg ? "login" : "register",
        reg ? "Уже есть аккаунт? Войти" : "Создать аккаунт игрока",
      ),
  );
}
const examples = [
  [
    "Раунд 03",
    "Ты обозначил выход уже после того, как напарник остановился. В этот момент вы потеряли общий темп.",
  ],
  [
    "Раунд 09",
    "Ты начал движение молча. На мини-карте видно, что второй игрок ещё занят в другом проходе.",
  ],
  [
    "Раунд 15",
    "Здесь ты заранее назвал момент выхода, получил ответ, и вы начали движение вместе. Именно это стоит повторить.",
  ],
];
const sample =
  "<h3>Почему мы с напарником выходим по одному?</h3><small>Учебный пример • текст и синтез речи</small>" +
  examples
    .map(
      ([r, t], i) =>
        "<article><strong>" +
        r +
        "</strong><p>" +
        t +
        "</p>" +
        btn("voice" + i, "▷ Прослушать комментарий") +
        "</article>",
    )
    .join("") +
  "<h3>Упражнение на 5 матчей</h3><p>Перед совместным выходом назови момент старта и дождись ответа. После каждой игры отметь один раунд, в котором вы начали движение одновременно.</p>";
function request(o) {
  return (
    "<p>Загрузи запись экрана одного матча от своего лица в отдельную папку. Открой просмотр по ссылке. Не добавляй личные файлы. Ссылку получат команда и назначенный тренер.</p>" +
    link("https://drive.google.com/drive/my-drive", "Открыть Google Диск") +
    form(
      o ? "edit" : "orders",
      field("source", "Ссылка на папку Google Диска", "url", o?.source) +
        '<label>Один вопрос о матче<textarea required minlength="5" maxlength="500" name="question" placeholder="Почему я часто выхожу без поддержки?">' +
        esc(o?.question) +
        "</textarea></label><small>Сначала проверим запись. Оплата тестовая, деньги не списываются.</small>",
      o ? "Отправить повторно" : "Отправить на проверку",
      o?.id,
    )
  );
}
function verify(c) {
  return c.proof
    ? "<p>" + esc(c.email) + " • допуск подтверждён</p>"
    : "<details><summary>Допуск " +
        esc(c.email) +
        "</summary>" +
        form(
          "verify",
          '<input type="hidden" name="id" value="' +
            c.id +
            '">' +
            field("steam", "Профиль Steam", "url") +
            field("faceit", "Профиль FACEIT", "url") +
            field("hours", "Часы в Counter-Strike", "number") +
            field("level", "Уровень FACEIT", "number"),
          "Подтвердить проверку",
        ) +
        "</details>";
}
function card(o) {
  const role = data.user.role,
    player = role === "player",
    coach = role === "coach",
    s = o.state;
  const act = (a, f, t) => form(a, f, t, o.id);
  let html =
    '<div class="status">' +
    states[s] +
    "</div><small>№ " +
    o.id.slice(0, 8) +
    " · " +
    time(o.created) +
    "</small><strong>" +
    esc(o.question) +
    "</strong>";
  if (o.source) html += "<br>" + link(o.source, "Запись матча");
  if (o.reason) html += "<p>" + esc(o.reason) + "</p>";
  if (o.paid)
    html += "<small>Тестовая оплата 790 ₽ · " + time(o.paid) + "</small>";
  if (s === "paid") html += "<p>Выдача до " + time(o.deadline) + "</p>";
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
      (s === "repair"
        ? "Хранение продлено до закрытия обращения"
        : "Скачать до " + time(o.until)) +
      "</small>";
  if (s === "pending" && role === "team") {
    const available = data.coaches.filter(
      (c) =>
        c.proof &&
        !data.orders.some(
          (x) =>
            x.coach === c.id &&
            ["offer", "paid", "blocked", "repair"].includes(x.state),
        ),
    );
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
  if (s === "blocked" && player)
    html += act("extend", "", "Согласиться ещё на 24 часа");
  if (["paid", "blocked"].includes(s) && player)
    html += act("refund", "", "Отменить и вернуть 790 ₽");
  if (s === "paid" && !player)
    html +=
      "<details><summary>Не хватает эпизодов</summary>" +
      act("block", field("reason", "Причина"), "Сообщить игроку") +
      "</details>";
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
    if (!o.feedback)
      html +=
        "<details><summary>После пяти матчей</summary>" +
        act(
          "feedback",
          field("answer", "Что и когда ты пробовал?") +
            field("count", "В скольких матчах из пяти получилось?", "number") +
            field("example", "Опиши один эпизод"),
          "Отправить отзыв",
        ) +
        "</details>";
    html +=
      "<details><summary>Есть проблема с разбором</summary>" +
      act(
        "repair",
        field("reason", "Что нужно исправить?"),
        "Бесплатное исправление",
      ) +
      "</details>";
  }
  if (["delivered", "repair"].includes(s) && player)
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
function cabinet() {
  if (!data) return auth(false);
  const { user, orders, coaches } = data;
  show(
    names[user.role],
    "<small>" +
      esc(user.email) +
      "</small>" +
      btn("refresh", "Обновить") +
      btn("logout", "Выйти") +
      (user.role === "player"
        ? btn("new", "+ Новый разбор")
        : coaches.map(verify).join("")) +
      (orders.length ? orders.map(card).join("") : "<p>Заявок пока нет.</p>"),
  );
}
function enter() {
  if (ordering && data?.user.role === "player") {
    ordering = false;
    show("Заявка на разбор", request() + btn("refresh", "Мои заказы"));
  } else cabinet();
}
document.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  try {
    if (act === "close") return dialog.close();
    if (act === "sample")
      return show("Пример разбора", sample + btn("new", "Заказать разбор →"));
    if (act.startsWith("voice")) {
      if (!window.speechSynthesis)
        throw Error("Озвучка не поддерживается этим браузером");
      const v = new SpeechSynthesisUtterance(examples[+act.at(-1)][1]);
      v.lang = "ru-RU";
      speechSynthesis.cancel();
      v.onerror = (ev) => {
        if (ev.error === "interrupted" || ev.error === "canceled") return;
        error.textContent =
          "Не удалось воспроизвести голос. Текст доступен в карточке.";
      };
      return speechSynthesis.speak(v);
    }
    if (act === "register") return auth(true);
    if (act === "logout") {
      await api("logout", {});
      ordering = false;
    }
    if (act === "new") ordering = true;
    if (act === "refresh") ordering = false;
    await refresh();
    if (!data && act === "new") return auth(true);
    enter();
  } catch (err) {
    if (!dialog.open) show("Ошибка", "");
    error.textContent = err.message;
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    { id, action } = f.dataset;
  if (
    action === "refund" &&
    !confirm("Оформить тестовый возврат? Ссылки будут удалены.")
  )
    return;
  const body = Object.fromEntries(new FormData(f));
  f.querySelector("button").disabled = true;
  try {
    await api(id ? "orders/" + id : action, { ...body, action });
    await refresh();
    enter();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    f.querySelector("button").disabled = false;
  }
});
refresh().catch(() => {});
