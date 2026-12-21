import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
test("P1: order, approval, delivery, correction, feedback and refund", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "replay-"));
  const port = 31000 + Math.floor(Math.random() * 9000);
  const server = spawn(process.execPath, ["server.js"], {
    windowsHide: true,
    env: { YANDEX_METRIKA_ID: "123456789", PORT: port, DATA_DIR: dir, NODE_ENV: "test" },
  });
  t.after(async () => {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    rmSync(dir, { recursive: true, force: true });
  });
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("Startup failed");
    }),
  ]);
  function session() {
    const cookies = new Map();
    const request = async (path, body, status = 200) => {
      const r = await fetch("http://127.0.0.1:" + port + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: { cookie: [...cookies].map(([k,v])=>k+"="+v).join("; "), "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const header of r.headers.getSetCookie()) {
        const [key,value]=header.split(";")[0].split("=");
        if(value) cookies.set(key,value); else cookies.delete(key);
      }
      const result = await r.json();
      assert.equal(r.status, status, result.error);
      const goal = r.headers.get("X-Replay-Goal") || result?.goal;
      if (goal) request.goals.push(goal);
      return result;
    };
    request.goals = [];
    return request;
  }
  const player = session(),
    team = session(),
    coach = session(),
    other = session();
  for (const row of readFileSync(join(dir, "staff.txt"), "utf8")
    .trim()
    .split("\n")) {
    const [email, password] = row.split(" ");
    await (email.startsWith("team") ? team : coach)("login", {
      email,
      password,
    });
  }
  await player("analytics/consent", {choice:"yes",source:"test"},409);
  const {counter}=await player("analytics/consent");
  assert.equal(counter,123456789);
  await player("analytics/consent", {choice:"yes",source:"test",counter});
  await other("analytics/consent", {choice:"no",source:"test"});
  for(const subject of [player,other]) for(const event of ["pageview","pageview","cta_click"])
    await subject("analytics/event",{event,question:"should never be recorded"});
  for (const [i, s] of [player, other].entries())
    await s("register", {
      email: i + "@example.org",
      password: "example-password",
      role: "team",
    });
  const input = {
    source: "https://drive.google.com/drive/folders/demo",
    question: "Мой вопрос?",
  };
  await t.test("Guest cannot order (401)", async () => {
    await session()("orders", input, 401);
  });
  const created = await player("orders", input);
  assert.deepEqual(player.goals,["cta_click","signup"]);
  assert.deepEqual(other.goals,[]);
  const { coaches, orders } = await team("me");
  const path = "orders/" + orders[0].id;
  const id = coaches[0].id;
  assert.equal(orders[0].id, created.id);
  await t.test("Registration grants only player rights", async () => {
    const me = await other("me");
    assert.equal(me.user.role, "player");
    assert.deepEqual(me.coaches, []);
  });
  await t.test("Second player cannot see or change first order (403)", async () => {
    assert.deepEqual((await other("me")).orders, []);
    await other(path, { action: "refund" }, 403);
    const own = (await player("me")).orders[0];
    assert.equal(own.state, "pending");
    assert.equal(own.question, input.question);
  });
  await t.test("Revision explains rejection and keeps payment closed", async () => {
    await team(path, { action: "reject", reason: "Запись закрыта" });
    const [order] = (await player("me")).orders;
    assert.equal(order.state, "revise");
    assert.equal(order.reason, "Запись закрыта");
    await player(path, { action: "pay", accept: true }, 409);
    await player(path, { action: "edit", ...input, source: input.source + "1" });
    assert.equal((await team("me")).orders[0].state, "pending");
  });
  const offer = { action: "offer", coach: id, checked: true };
  await team(path, offer, 400);
  await team("verify", {
    id,
    steam: "https://steamcommunity.com/id/test",
    faceit: "https://faceit.com/en/players/test",
    hours: 4100,
    level: 10,
  });
  await t.test("Only explicit consent starts the 24-hour review at 790 rubles", async () => {
    await team(path, { ...offer, checked: "false" }, 400);
    await team(path, offer);
    await player(path, { action: "pay", accept: "false" }, 400);
    assert.equal((await player("me")).orders[0].state, "offer");
    assert.deepEqual((await coach("me")).orders, []);
    await player(path, { action: "pay", accept: true });
    const [order] = (await coach("me")).orders;
    assert.equal(order.source, input.source + "1");
    assert.equal(order.question, input.question);
    assert.equal(order.price, 790);
    assert.equal(order.deadline - order.paid, 24 * 60 * 60 * 1000);
    assert.equal((await player("me")).orders[0].deadline, order.deadline);
  });
  const release = {
    action: "release",
    folder: input.source + "2",
    clip1: "a",
    clip2: "b",
    clip3: "c",
    voice1: true,
    voice2: true,
    voice3: true,
    confirmed: true,
    step: "a",
    situation: "b",
    control: "c",
  };
  await t.test("Incomplete or unconfirmed review stays private", async () => {
    await player(path, release, 403);
    await team(path, release, 403);
    for (const invalid of [
      { folder: input.source + "1?usp=sharing" },
      { confirmed: "false" },
      { voice1: "false" },
      { voice2: false },
      { voice3: null },
      { clip3: " A " },
      { control: "" },
    ]) await coach(path, { ...release, ...invalid }, 400);
    const [order] = (await player("me")).orders;
    assert.equal(order.state, "paid");
    assert.equal(order.folder, undefined);
    assert.equal(order.exercise, undefined);
  });
  await coach(path, release);
  await t.test("Player receives three clips and exercise, second player sees none", async () => {
    const order = (await player("me")).orders[0];
    assert.equal(order.state, "delivered");
    assert.deepEqual(order.clips, ["a", "b", "c"]);
    assert.deepEqual(order.exercise, ["a", "b", "c"]);
    assert.equal(order.folder, release.folder);
    assert.deepEqual((await other("me")).orders, []);
    await other(path, {action: "refund", reason: "Нет доступа"}, 403);
    assert.equal((await player("me")).orders[0].state, "delivered");
  });
  await t.test("An occupied coach gets the repair after the next reservation is cancelled", async () => {
    const next = "orders/" + (await other("orders", input)).id;
    await team(next, offer);
    await player(path, { action: "repair", reason: "Плохо слышно" });
    const [queued] = (await player("me")).orders;
    assert.equal(queued.state, "repairQueued");
    assert.equal((await team("me")).coaches[0].busy, true);
    await coach(path, release, 409);
    await player(next, { action: "cancel" }, 403);
    await other(next, { action: "cancel" });
    const [cancelled] = (await other("me")).orders;
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.source, undefined);
    await other(next, { action: "pay", accept: true }, 409);
    const [active] = (await coach("me")).orders;
    assert.equal(active.state, "repair");
    assert.equal(active.repairDeadline, queued.repairDeadline);
    await coach(path, release, 400);
    await coach(path, { ...release, clip2: "new-audio.mp4" });
  });
  await t.test("Player records five matches and the team receives feedback", async () => {
    for (let i = 1; i <= 5; i++) {
      await player(path, { action: "match" });
      assert.equal((await player("me")).orders[0].matches, i);
    }
    await player(path, { action: "match" }, 400);
    await player(path, {
      action: "feedback",
      count: 3,
      answer: "Заранее называл момент выхода",
      example: "В девятом раунде вышли вместе",
    });
    const order = (await team("me")).orders.find((o) => o.id === created.id);
    assert.equal(order.feedback.count, 3);
    assert.equal(order.feedback.example, "В девятом раунде вышли вместе");
  });
  await t.test("Opt-in analytics counts six events once and protects the team report", async () => {
    await session()("analytics/summary",null,401);
    await player("analytics/summary",null,403);
    await coach("analytics/summary",null,403);
    await player("analytics/event",{event:"activation"},400);
    await player("analytics/consent",{choice:"no"});
    await player("analytics/event",{event:"pageview"});
    const result=await team("analytics/summary");
    assert.equal(result.daily.length,1);
    const {day, ...row}=result.daily[0];
    assert.deepEqual(row,{source:"test",visits:1,cta:1,signups:1,orders:1,activations:1,sessions:1});
    assert.deepEqual(player.goals,["cta_click","signup","activation"]);
    assert.deepEqual(other.goals,[]);
    assert.deepEqual(result.cohort,{signups:0,activated:0});
    assert.ok(!JSON.stringify(result).includes("should never be recorded"));
  });
  await player(path, { action: "refund", reason: "Нет доступа" });
  assert.equal((await player("me")).orders[0].folder, undefined);
  await t.test("Revocation blocks further work and still permits a refund", async () => {
    const next = "orders/" + (await player("orders", input)).id;
    await team(next, offer);
    await player(next, { action: "pay", accept: true });
    await team("revoke", { id });
    assert.equal((await player("me")).orders[0].state, "blocked");
    assert.equal((await player("me")).orders[0].canExtend, false);
    await coach(next, release, 403);
    await player(next, { action: "extend" }, 409);
    await player(next, { action: "refund" });
    assert.equal((await player("me")).orders[0].state, "refunded");
  });
  await t.test("Cancelling one of ten active requests frees one slot", async () => {
    let order;
    for (let i = 0; i < 10; i++) order = await other("orders", input);
    await other("orders", input, 409);
    await other("orders/" + order.id, { action: "cancel" });
    await other("orders", input);
    await other("orders", input, 409);
  });
});
