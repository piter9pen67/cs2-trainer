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
function folderId(url) {
  return new URL(url).pathname.split("/").pop();
}
function clipNames(clips) {
  return clips.map((name) => name.trim().toLowerCase()).sort();
}
export function occupiedCoaches(all) {
  return new Set(
    all.filter((o) => ["offer", "paid", "repair"].includes(o.state))
      .map((o) => o.coach),
  );
}
// Reconcile existing orders too, including repairs assigned before queues existed.
export function schedule(all, verified) {
  const changed = [];
  for (const o of all) {
    if (!["offer", "paid"].includes(o.state) || verified(o.coach)) continue;
    if (o.state === "offer") {
      o.state = "pending";
      o.coach = null;
      delete o.reserve;
      o.reason = "Подбираем другого тренера";
    } else {
      o.state = "blocked";
      o.reason = "Допуск тренера отозван";
    }
    changed.push(o);
  }
  const repairs = all
    .filter((o) => ["repair", "repairQueued"].includes(o.state))
    .sort((a, b) =>
      a.repairDeadline - b.repairDeadline ||
      Number(a.state === "repairQueued") - Number(b.state === "repairQueued") ||
      a.id.localeCompare(b.id),
    );
  const busy = occupiedCoaches(all.filter((o) => o.state !== "repair"));
  for (const o of repairs) {
    const active = !busy.has(o.coach) && verified(o.coach);
    if (active) busy.add(o.coach);
    const state = active ? "repair" : "repairQueued";
    if (o.state === state) continue;
    o.state = state;
    changed.push(o);
  }
  return changed;
}
export function sweep(o, now) {
  if (["repair", "repairQueued"].includes(o.state)) {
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
    case "cancel":
      at(isPlayer, "pending", "revise", "offer");
      clear(o);
      delete o.reserve;
      Object.assign(o, { state: "cancelled", coach: null, reason: "" });
      break;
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
      check(!occupiedCoaches(all).has(id), "Тренер занят", 409);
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
      check(
        verified(o.coach) && !occupiedCoaches(all).has(o.coach),
        "Тренер сейчас недоступен. Попробуйте позже или оформите возврат.",
        409,
      );
      if (o.state === "repairLate") {
        o.repairDeadline = now + day;
        o.state = "repair";
        break;
      }
      o.deadline = now + day;
      o.state = "paid";
      o.reason = "";
      break;
    case "refund":
      at(isPlayer, "paid", "blocked", "delivered", "repair", "repairQueued", "repairLate");
      o.reason = o.until ? text(b.reason) : "Отмена до выдачи";
      o.refunded = now;
      o.state = "refunded";
      clear(o);
      break;
    case "repair":
      at(isPlayer, "delivered");
      o.reason = text(b.reason);
      o.state = verified(o.coach) && !occupiedCoaches(all).has(o.coach)
        ? "repair" : "repairQueued";
      o.repairDeadline = now + day;
      break;
    case "release": {
      at(coach, "paid", "repair");
      check(now < (o.state === "repair" ? o.repairDeadline : o.deadline), "Срок истёк");
      check(b.confirmed === true, "Подтвердите проверку трёх эпизодов");
      const url = folder(b.folder);
      check(
        folderId(url) !== folderId(o.source),
        "Используйте отдельную папку для результата",
      );
      const clips = [1, 2, 3].map((i) => {
        check(
          b["voice" + i] === true,
          "Подтвердите голосовой комментарий к каждому эпизоду",
        );
        return text(b["clip" + i]);
      });
      const names = clipNames(clips);
      check(
        new Set(names).size === 3,
        "Укажите три разных файла",
      );
      const exercise = [b.step, b.situation, b.control].map(text);
      if (o.state === "repair") {
        const previous = clipNames(o.clips);
        check(
          folderId(url) !== folderId(o.folder) ||
            names.some((name, i) => name !== previous[i]) ||
            exercise.some((part, i) => part !== o.exercise[i]),
          "Для повторной выдачи измените папку, имя клипа или упражнение",
        );
      }
      Object.assign(o, {
        state: "delivered",
        folder: url,
        clips,
        exercise,
        first: o.first || now,
        issued: now,
        matches: o.matches ?? 0,
        feedback: o.feedback ?? null,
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
      check(!o.feedback, "Отзыв уже отправлен", 409);
      check(o.matches === 5, "Сначала отметьте пять матчей");
      check(
        ["string", "number"].includes(typeof b.count) && /^[0-5]$/.test(b.count),
        "От 0 до 5 матчей",
      );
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
