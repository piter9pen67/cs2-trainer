import { randomUUID } from "node:crypto";
export const day = 86400000;
export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { public: message, status });
}
function text(v) {
  check(
    typeof v === "string" && v.trim() && v.length <= 500,
    "Заполните поля, до 500 символов каждое",
  );
  return v.trim();
}
function folder(v) {
  const s = text(v);
  check(
    /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[\w-]+(?:\?[\w=&%.-]+)?$/.test(
      s,
    ),
    "Нужна ссылка на папку Google Диска. Откройте папку и скопируйте ссылку.",
  );
  return s;
}
function input(b) {
  const question = text(b.question);
  check(
    question.length >= 5 && (question.match(/\?/g) || []).length <= 1,
    "Задайте один конкретный вопрос",
  );
  return { source: folder(b.source), question };
}
export function create(owner, b) {
  return {
    id: randomUUID(),
    owner,
    ...input(b),
    state: "pending",
    created: Date.now(),
  };
}
function clear(o) {
  for (const key of ["source", "folder", "clips", "exercise"]) delete o[key];
}
export function sweep(o, now) {
  if (o.state === "repair") {
    if (!o.repairDeadline) {
      o.repairDeadline = now + day;
      return true;
    }
    if (now < o.repairDeadline) return false;
    o.state = "repairLate";
  } else if (o.state === "offer" && now >= o.reserve) {
    Object.assign(o, {
      state: "pending",
      coach: null,
      reason: "Резерв истёк. Команда проверит доступность тренера.",
    });
  } else if (o.state === "paid" && now >= o.deadline) {
    Object.assign(o, { state: "blocked", reason: "Срок выдачи истёк" });
  } else if (o.state === "delivered" && now >= o.until) {
    clear(o);
    o.state = "expired";
  } else return false;
  return true;
}
export function change(o, u, b, all, verified, now) {
  const isPlayer = u.role === "player" && u.id === o.owner,
    team = u.role === "team",
    coach = u.role === "coach" && o.coach === u.id;
  check(isPlayer || team || coach, "Нет доступа", 403);
  const at = (who, ...states) => {
    check(who, "Нет доступа", 403);
    check(states.includes(o.state), "Статус изменился. Обновите заказы.", 409);
  };
  switch (b.action) {
    case "reject":
      at(team, "pending");
      o.state = "revise";
      o.reason = text(b.reason);
      o.revised = now;
      break;
    case "edit":
      at(isPlayer, "revise");
      Object.assign(o, input(b), { state: "pending", reason: "" });
      break;
    case "offer": {
      at(team, "pending");
      const id = +b.coach;
      check(
        b.checked === true && verified(id),
        "Проверьте запись, вопрос и допуск тренера",
      );
      check(
        !all.some(
          (x) =>
            x.coach === id &&
            ["paid", "offer", "blocked", "repair"].includes(x.state),
        ),
        "Тренер занят",
        409,
      );
      Object.assign(o, {
        state: "offer",
        coach: id,
        offered: now,
        reserve: now + day,
        reason: "",
      });
      break;
    }
    case "pay":
      at(isPlayer, "offer");
      check(
        b.accept === true && verified(o.coach) && now < o.reserve,
        "Примите условия при действующем резерве",
      );
      Object.assign(o, {
        state: "paid",
        accepted: now,
        price: 790,
        paid: now,
        original: now + day,
        deadline: now + day,
      });
      break;
    case "block":
      at(team || coach, "paid");
      o.state = "blocked";
      o.reason = text(b.reason);
      break;
    case "extend":
      at(isPlayer, "blocked", "repairLate");
      if (o.state === "repairLate") {
        check(verified(o.coach) && !all.some(x => x !== o && x.coach === o.coach && ["paid","offer","blocked","repair"].includes(x.state)), "Тренер сейчас недоступен. Попробуйте позже или оформите возврат.");
        o.repairDeadline = now + day;
        o.state = "repair";
        break;
      }
      o.deadline = now + day;
      o.state = "paid";
      o.reason = "";
      break;
    case "refund":
      at(isPlayer, "paid", "blocked", "delivered", "repair", "repairLate");
      o.reason = o.until ? text(b.reason) : "Отмена до выдачи";
      o.refunded = now;
      o.state = "refunded";
      clear(o);
      break;
    case "repair":
      at(isPlayer, "delivered");
      o.state = "repair";
      o.repairDeadline = now + day;
      o.reason = text(b.reason);
      break;
    case "release": {
      at(coach, "paid", "repair");
      check(now < (o.state === "repair" ? o.repairDeadline : o.deadline), "Срок истёк");
      check(b.confirmed === true, "Подтвердите проверку трёх эпизодов");
      const url = folder(b.folder);
      check(
        url.split("?")[0].split("/").pop() !==
          o.source.split("?")[0].split("/").pop(),
        "Используйте отдельную папку для результата",
      );
      const clips = [1, 2, 3].map((i) => {
        check(
          b["voice" + i] === true,
          "Подтвердите голосовой комментарий к каждому эпизоду",
        );
        return text(b["clip" + i]);
      });
      check(
        new Set(clips.map((c) => c.toLowerCase())).size === 3,
        "Укажите три разных файла",
      );
      const exercise = [b.step, b.situation, b.control].map(text);
      Object.assign(o, {
        state: "delivered",
        folder: url,
        clips,
        exercise,
        first: o.first || now,
        issued: now,
        matches: 0,
        feedback: null,
        repairDeadline: null,
        until: now + 14 * day,
        reason: "",
      });
      break;
    }
    case "match":
      at(isPlayer, "delivered");
      check(!o.feedback && (o.matches || 0) < 5, "Серия завершена");
      o.matches = (o.matches || 0) + 1;
      break;
    case "feedback":
      at(isPlayer, "delivered");
      check(/^[0-5]$/.test(b.count), "От 0 до 5 матчей");
      o.feedback = {
        answer: text(b.answer),
        count: +b.count,
        example: text(b.example),
        at: now,
      };
      break;
    default:
      check(false, "Неизвестное действие");
  }
}
