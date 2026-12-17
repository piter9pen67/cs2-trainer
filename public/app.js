const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  view = $("#view"),
  error = $("#error");
let selected = "", query = "", filter = "", page = 0;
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
  return j;
}
async function refresh() {
  data = await api("me");
  badge();
}
function show(title, html) {

  error.textContent = "";
  dialog.classList.toggle("wide", title === "Мои заказы" || title === "Заказы" || title === "Заказ");
  view.innerHTML = "<h2>" + title + "</h2>" + html;
  dialog.prepend($("#alertBox"));
  if (!dialog.open) dialog.showModal();
  const password = view.querySelector("input[type=password]");
  if (password)
    password.autocomplete =
      ["login","code"].includes(password.form.dataset.action)
        ? "current-password"
        : "new-password";
  dialog.scrollTop = 0;
}
dialog.onclose = () => {
  ordering = false;
  selected = "";
  document.body.append($("#alertBox"));
  view.replaceChildren();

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
      ) + (reg ? "" : btn("forgot","Забыли пароль?")),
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
  "<h3>Почему мы с напарником выходим по одному?</h3><small>Учебный пример • тактические схемы с синтезированной озвучкой</small>" +
  examples
    .map(
      ([r, t], i) =>
        "<article><strong>" +
        r +
        '</strong><video controls playsinline preload="metadata" aria-label="'+r+'" src="/round'+(i+1)+'.mp4"></video><p>' +
        t +
        "</p>" +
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
  const info = JSON.parse(c.proof || "{}");
  const id = '<input type="hidden" name="id" value="'+c.id+'">';
  return "<details><summary>" + esc(c.email) + (c.proof ? " · допущен" : " · без допуска") +
    "</summary>" + form("verify", id +
      field("steam","Профиль Steam","url",info.steam) +
      field("faceit","Профиль FACEIT","url",info.faceit) +
      field("hours","Часы в Counter-Strike","number",info.hours) +
      field("level","Уровень FACEIT","number",info.level),
      c.proof ? "Сохранить проверку" : "Подтвердить проверку") +
    (c.proof ? form("revoke",id,"Отозвать допуск") : "") + "</details>";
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
  if (s === "repair") html += "<p>Исправить до " + time(o.repairDeadline) + "</p>";
  if (s === "repairLate" && player) html += "<p>Выбери возврат или продли исправление на сутки.</p>" + act("extend","","Дать ещё 24 часа");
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
      (["repair","repairLate"].includes(s)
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
    if (!o.feedback) {
      html += "<p>Сыграно матчей с упражнением · " + (o.matches || 0) + "/5</p>" +
        (o.matches === 5 ? "<h3>Как прошло упражнение? Оставь отзыв</h3>" : act("match","","+ Отметить сыгранный матч"));
      html +=
        (o.matches === 5 ? "<details open>" : "<details>") + "<summary>Отзыв после пяти матчей</summary>" +
        act(
          "feedback",
          field("answer", "Что и когда ты пробовал?") +
            field("count", "В скольких матчах из пяти получилось?", "number") +
            field("example", "Опиши один эпизод"),
          "Отправить отзыв",
        ) +
        "</details>";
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
  if (["delivered", "repair", "repairLate"].includes(s) && player)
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
  show("Сохрани резервный код", "<p>Код понадобится для смены забытого пароля. Сохрани его в менеджере паролей. Он одноразовый и показывается только сейчас.</p><code>" +
    esc(code) + "</code>" + btn(reset ? "login" : "continue", reset ? "Войти с новым паролем" : "Продолжить"));
}
function notice(o) {
  if (o.state === "delivered" && !o.feedback && data.user.role === "player" &&
      (o.matches === 5 || Date.now() >= o.issued + 3 * 86400000))
    return o.matches === 5 ? "Серия завершена. Оставь отзыв" : "Уже сыграл пять матчей? Поделись результатом";
  return states[o.state];
}
function key(o) {
  return "replay:"+data.user.id+":"+o.id;
}
function version(o) {
  return [notice(o),o.issued,o.offered,o.deadline,o.repairDeadline,o.reason,o.feedback?.at].join("|");
}
function unseen(o) {
  return localStorage.getItem(key(o)) !== version(o);
}
function badge() {
  const count = data?.orders.filter(unseen).length || 0;
  $("#account").textContent = data ? "Кабинет" + (count ? " · "+count : "") : "Войти";
}
function listOrders() {
  const matching = data.orders.filter(o =>
    (!filter || (filter === "unread" ? unseen(o) : o.state === filter)) &&
    (o.id+" "+o.question).toLowerCase().includes(query.trim().toLowerCase()));
  const pages = Math.max(1,Math.ceil(matching.length/6));
  page = Math.max(0, Math.min(page,pages-1));
  $("#orders").innerHTML = matching.slice(page*6,page*6+6).map(o =>
    '<button class="order" data-act="open-'+o.id+'"><small>' +
    (unseen(o) ? "● " : "") + esc(notice(o)) + "</small><strong>" + esc(o.question) +
    "</strong><small>№ "+o.id.slice(0,8)+" · "+time(o.created)+"</small></button>"
  ).join("") || "<p>Заявок по этим условиям нет.</p>";
  if (pages > 1) $("#orders").innerHTML += (page ? btn("prev","← Назад") : "") +
    (page+1)+" / "+pages+(page+1 < pages ? btn("next","Далее →") : "");
}
function cabinet() {
  if (!data) return auth(false);
  const { user, orders, coaches } = data;
  const order = orders.find(o=>o.id===selected);
  if (order) {
    localStorage.setItem(key(order),version(order));
    badge();
    show("Заказ",btn("back","← Все заказы")+btn("refresh","Обновить")+card(order));
    return;
  }
  selected = "";
  show(user.role==="player" ? "Мои заказы" : "Заказы",
    "<small>"+names[user.role]+" · "+esc(user.email)+"</small>" +
    (user.role==="player" ? btn("new","+ Новый разбор") : "") +
    (user.role==="team" ? btn("coaches","Тренеры") : "") +
    btn("refresh","Обновить")+btn("security","Резервный код")+btn("logout","Выйти")+
    '<div class="filters"><input id="query" type="search" aria-label="Поиск" placeholder="Номер или вопрос" value="'+esc(query)+'">'+
    '<select aria-label="Статус" id="filter"><option value="">Все статусы</option><option value="unread">Новые уведомления</option>'+
    Object.entries(states).map(([v,t])=>'<option value="'+v+'">'+t+'</option>').join("")+
    '</select></div><div id="orders"></div>');
  $("#filter").value = filter;
  $("#query").oninput = e => {query=e.target.value;page=0;listOrders();};
  $("#filter").onchange = e => {filter=e.target.value;page=0;listOrders();};
  listOrders();
}
function coachesView() {
  show("Тренеры",btn("back","← Заказы")+data.coaches.map(verify).join(""));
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
    if (act === "forgot") return show("Смена пароля",
      "<p>Введи одноразовый код, сохранённый при регистрации или в кабинете.</p>"+
      form("reset",field("email","Почта","email")+field("code","Резервный код")+field("password","Новый пароль от 10 символов","password"),"Сменить пароль")+btn("login","Назад ко входу"));
    if (act === "security") return show("Резервный код",
      "<p>Старый код перестанет действовать.</p>"+form("code",field("password","Текущий пароль","password"),"Получить новый код")+btn("back","← Заказы"));
    if (act === "coaches") return coachesView();
    if (act === "prev" || act === "next") {
      page += act === "next" ? 1 : -1;
      return listOrders();
    }
    if (act === "back") selected="";
    if (act.startsWith("open-")) {
      selected=act.slice(5);
      $("#alertBox").hidden=true;
      ordering=false;
    }
    if (act === "register") return auth(true);
    if (act === "logout") {
      await api("logout", {});
      selected=query=filter="";
      page=0;
      $("#alertBox").hidden=true;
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
  if (action === "revoke" && !confirm("Закрыть тренеру доступ к заказам и снять неоплаченные резервы?")) return;
  const body = Object.fromEntries(new FormData(f));
  f.querySelector("button").disabled = true;
  try {
    const result = await api(id ? "orders/" + id : action, { ...body, action });
    await refresh();
    if (result.code) return recovery(result.code,action==="reset");
    if (action==="verify" || action==="revoke") return coachesView();
    if (action==="orders") {
      query=filter="";
      page=0;
      selected=data.orders[0]?.id;
    }
    enter();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    f.querySelector("button").disabled = false;
  }
});
async function poll() {
  if (!data) return;
  const previous = data;
  const latest = await api("me");
  if (previous !== data) return;
  if (latest?.user.id !== previous.user.id) {
    data = latest;
    selected=query=filter="";
    $("#alertBox").hidden=true;
    badge();
    if (dialog.open) cabinet();
    return;
  }
  const changed = latest.orders.filter(o=>unseen(o));
  data = latest;
  badge();
  if ($("#orders")) listOrders();
  if (selected && !latest.orders.some(o=>o.id===selected)) cabinet();
  const next = changed[0];
  const box = $("#alertBox");
  if (!next) {box.hidden=true;return;}
  box.hidden=false;
  box.innerHTML=btn("open-"+next.id,esc(notice(next))+" · № "+next.id.slice(0,8)+" →");
}
refresh().catch(() => {});
setInterval(()=>poll().catch(()=>{}),10000);
