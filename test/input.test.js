import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { create } from "../rules.js";

function render(order, expression, localStorage = {}) {
  // Load the actual renderer without starting routing or network polling.
  const js = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  const stop = js.indexOf("function badge()");
  assert.ok(stop > 0, "Review the UI harness after app.js changes");
  return runInNewContext(js.slice(0, stop) +
    '\ndata = {user:{role:"player", id:1}, orders:[order]}; ' + expression, {
      order, localStorage, document: {querySelector: () => ({}), addEventListener() {}}
    }, {timeout: 2000});
}

test("Question markup is text in the player order card", () => {
  const order = create(1, {
    source: "https://drive.google.com/drive/folders/demo",
    question: "<script>DEMO</script> Где ошибка?",
  });
  const html = render(order, "card(order)");
  assert.ok(html.includes("&lt;script&gt;DEMO&lt;/script&gt; Где ошибка?"));
  assert.ok(!html.includes("<script>"));
});

test("Read receipts discard private reasons and remove only legacy order entries", () => {
  const order = create(1, {
    source: "https://drive.google.com/drive/folders/demo",
    question: "Почему я выхожу один?",
  });
  order.state = "revise";
  order.reason = "Личное сообщение игроку";
  const legacy = "replay:1:" + order.id;
  const storage = {
    [legacy]: order.reason,
    other: "keep",
    removeItem(k) { delete this[k]; },
  };
  const receipt = render(order, "version(order)", storage);
  assert.ok(!receipt.includes(order.reason));
  assert.equal(storage[legacy], undefined);
  assert.equal(storage.other, "keep");
});

test("The feedback form appears only after match five and disappears after submission", () => {
  const order = { id: "order", state: "delivered", question: "Test", created: 1, matches: 4 };
  const card = () => render(order, "card(order)");
  assert.doesNotMatch(card(), /data-action="feedback"/);
  order.matches = 5;
  assert.match(card(), /data-action="feedback"/);
  order.feedback = { count: 3, answer: "a", example: "b" };
  assert.doesNotMatch(card(), /data-action="feedback"/);
});
