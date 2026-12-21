import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { analytics } from "../analytics.js";

test("Seven-day activation excludes fresh, expired and test registrations", () => {
  const db = new DatabaseSync(":memory:");
  const metrics = analytics(db, false);
  const event = db.prepare("INSERT INTO events(user_id,event,created_at,source,dedup) VALUES(?,?,?,?,?)");
  const day = 86400000;
  for (const [id,age,delay,source="telegram"] of [
    [1,8,7*day], [2,10,7*day+1], [3,9,null], [4,1,1], [5,8,1,"test"], [6,31,1]
  ]) {
    const start = Date.now()-age*day;
    event.run(id,"signup",start,source,"s"+id);
    event.run(id,"order_created",start+1,source,"o"+id);
    if (delay!==null) event.run(id,"activation",start+delay,source,"a"+id);
  }
  assert.deepEqual({...metrics.totals().cohort},{signups:3,activated:1});
  db.close();
});
