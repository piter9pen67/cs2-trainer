import test from "node:test";
import assert from "node:assert/strict";
import { create, change, sweep, schedule, day } from "../rules.js";
const source = "https://drive.google.com/drive/folders/input",
  question = "Почему теряю темп?";
const team = { role: "team" },
  p = { id: 1, role: "player" },
  c = { id: 2, role: "coach" };
const result = {
  confirmed: true,
  folder: source + "2",
  clip1: "a",
  clip2: "b",
  clip3: "c",
  voice1: true,
  voice2: true,
  voice3: true,
  step: "a",
  situation: "b",
  control: "c",
};
function setup() {
  const o = create(1, { source, question });
  function go(u, action, b = {}, now = 100) {
    change(o, u, { action, ...b }, [o], () => true, now);
  }
  go(team, "offer", { checked: true, coach: 2 });
  assert.throws(() => go(p, "pay"));
  assert.throws(() => go({ ...p, id: 8 }, "pay", { accept: true }));
  go(p, "pay", { accept: true });
  assert.throws(() => go(p, "pay", { accept: true }));
  assert.equal(o.deadline, 100 + day);
  return { go, o };
}
test("folder and privacy", () => {
  assert.throws(() => create(1, { source: "https://example.org", question }));
  const { go, o } = setup();
  assert.throws(() => go({ ...c, id: 5 }, "release", result));
  assert.throws(() => go(c, "release", { ...result, voice2: false }));
  assert.throws(() => go(c, "release", { ...result, clip3: "a" }));
  go(c, "release", result);
  go(p, "repair", { reason: "звук" });
  const limit = 100 + day;
  assert.equal(o.repairDeadline, limit);
  assert.equal(sweep(o, limit - 1), false);
  assert.equal(o.state, "repair");
  sweep(o, limit);
  assert.equal(o.state, "repairLate");
  assert.throws(() => go(c, "release", result, limit), {status: 409});
  sweep(o, 100 + 15 * day);
  assert.ok(o.source);
  const issued = 100 + 16 * day;
  go(p, "extend", {}, issued - 1000);
  assert.equal(o.state, "repair");
  assert.equal(o.repairDeadline, issued - 1000 + day);
  assert.throws(() => go(c, "release", result, issued), /измен/i);
  go(c, "release", { ...result, clip1: "fixed.mp4" }, issued);
  assert.equal(o.until, issued + 14 * day);
  sweep(o, o.until - 1);
  assert.ok(o.source && o.folder);
  sweep(o, 100 + 30 * day);
  assert.equal(o.state, "expired");
  for (const key of ["folder", "source", "clips", "exercise"])
    assert.equal(o[key], undefined);
});
test("deadline and refund", () => {
  const { go, o } = setup();
  sweep(o, 100 + day);
  assert.equal(o.state, "blocked");
  assert.throws(() => go(c, "release", result));
  go(p, "extend", {}, 100 + day);
  go(p, "refund");
  assert.throws(() => go(c, "release", result));
  assert.equal(o.source, undefined);
});

test("A blocked order frees its coach and needs a new availability check", () => {
  const { o, go } = setup();
  const now = 100 + 31 * day;
  sweep(o, now);
  const next = create(p.id, { source, question });
  const all = [o, next];
  const offer = { action: "offer", coach: c.id, checked: true };
  change(next, team, offer, all, () => true, now);
  const extend = (verified) => change(o, p, { action: "extend" }, all, verified, now);
  assert.throws(() => extend(() => true), { status: 409 });
  change(next, p, { action: "cancel" }, all, () => true, now);
  assert.throws(() => extend(() => false), { status: 409 });
  assert.equal(o.state, "blocked");
  extend(() => true);
  assert.equal(o.original, 100 + day);
  assert.equal(o.deadline, now + day);
  assert.throws(() => go(p, "cancel"));
});

test("A repair retains progress and cannot erase or replace a submitted review", () => {
  const { o, go } = setup();
  go(c, "release", result);
  const feedback = { count: 4, answer: "Вышел", example: "Раунд 3" };
  assert.throws(() => go(p, "feedback", feedback));
  for (let i = 0; i < 3; i++) go(p, "match");
  go(p, "repair", { reason: "Нет звука" });
  assert.throws(() => go(c, "release", {
    ...result, folder: result.folder + "?usp=sharing", clip1: " A ",
  }));
  go(c, "release", { ...result, clip1: "fixed" });
  assert.equal(o.matches, 3);
  go(p, "match");
  assert.throws(() => go(p, "feedback", feedback));
  go(p, "match");
  go(p, "feedback", feedback);
  const saved = structuredClone(o.feedback);
  go(p, "repair", { reason: "Уточнить упражнение" });
  go(c, "release", { ...result, clip1: "fixed", step: "Новый шаг" });
  assert.equal(o.matches, 5);
  assert.throws(() => go(p, "feedback", { ...feedback, count: 0 }));
  assert.deepEqual(o.feedback, saved);
});

test("Existing conflicts queue by deadline and expire without a silent extension", () => {
  const { o: active } = setup();
  const earlier = { ...active, id: "a", state: "repair", repairDeadline: 200 };
  const later = { ...earlier, id: "b", repairDeadline: 300 };
  const all = [later, earlier, active];
  const run = () => schedule(all, () => true);
  assert.equal(run().length, 2);
  assert.equal(earlier.state, "repairQueued");
  assert.equal(later.state, "repairQueued");
  assert.deepEqual(run(), []);
  active.state = "delivered";
  assert.deepEqual(run(), [earlier]);
  assert.equal(earlier.state, "repair");
  schedule(all, () => false);
  assert.equal(earlier.state, "repairQueued");
  change(earlier, p, { action: "refund", reason: "Срок" }, all, () => false, 180);
  assert.equal(earlier.state, "refunded");
  assert.equal(earlier.source, undefined);
  active.state = "paid";
  assert.equal(sweep(later, 299), false);
  assert.equal(sweep(later, 300), true);
  assert.equal(later.state, "repairLate");
  assert.throws(() => change(later, p, { action: "extend" }, all, () => true, 300), { status: 409 });
  active.state = "delivered";
  change(later, p, { action: "extend" }, all, () => true, 300);
  assert.equal(later.state, "repair");
  assert.equal(later.repairDeadline, 300 + day);
});

test("Unpaid requests can be cancelled before and after revision", () => {
  for (const state of ["pending", "revise"]) {
    const o = create(p.id, { source, question });
    o.state = state;
    change(o, p, { action: "cancel" }, [o], () => true, 100);
    assert.equal(o.state, "cancelled");
    assert.equal(o.source, undefined);
    assert.equal(o.refunded, undefined);
  }
});
