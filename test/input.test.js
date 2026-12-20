import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { create } from "../rules.js";

test("Question markup is text in the player order card", () => {
  const order = create(1, {
    source: "https://drive.google.com/drive/folders/demo",
    question: "<script>DEMO</script> Где ошибка?",
  });
  // Load the actual renderer without starting routing or network polling.
  const js = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  const stop = js.indexOf("function badge()");
  assert.ok(stop > 0, "Review the UI harness after app.js changes");
  const html = runInNewContext(js.slice(0, stop) +
    '\ndata = {user:{role:"player"}, orders:[order]}; card(order);', {
      order, document: {querySelector: () => ({}), addEventListener() {}}
    }, {timeout: 2000});
  assert.ok(html.includes("&lt;script&gt;DEMO&lt;/script&gt; Где ошибка?"));
  assert.ok(!html.includes("<script>"));
});
