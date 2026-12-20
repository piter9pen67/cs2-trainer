import test from "node:test";
import assert from "node:assert/strict";
import { create, change, sweep, day } from "../rules.js";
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
  go(c, "release", result, issued);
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
