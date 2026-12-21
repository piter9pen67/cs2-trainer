import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
const DAY=864e5;
const sources=new Set(["direct","productradar","telegram","direct_msg","test"]);
const source=s=>sources.has(s)?s:"direct";
export const dailyQuery=`SELECT date(created_at/1000,'unixepoch','+3 hours') day,source,
sum(event='pageview') visits,sum(event='cta_click') cta,sum(event='signup') signups,
sum(event='order_created') orders,sum(event='activation') activations,sum(event='session_start') sessions
FROM events GROUP BY day,source ORDER BY day DESC,source`;
const cohortQuery=`WITH c AS (SELECT user_id,created_at FROM events WHERE event='signup' AND source<>'test' AND created_at<=? AND created_at>=?)
SELECT count(*) signups,coalesce(sum(EXISTS(SELECT 1 FROM events a WHERE a.user_id=c.user_id
AND a.event='activation' AND a.created_at BETWEEN c.created_at AND c.created_at+604800000)),0) activated FROM c`;
const returnsQuery=`WITH c AS (SELECT user_id,date(created_at/1000,'unixepoch','+3 hours') d FROM events WHERE event='signup' AND source<>'test')
SELECT count(*) FILTER(WHERE d<=date('now','+3 hours','-1 day')) eligible_d1,
count(*) FILTER(WHERE d<=date('now','+3 hours','-7 days')) eligible_d7,
count(*) FILTER(WHERE EXISTS(SELECT 1 FROM events s WHERE s.user_id=c.user_id AND s.event='session_start' AND date(s.created_at/1000,'unixepoch','+3 hours')=date(c.d,'+1 day'))) returned_d1,
count(*) FILTER(WHERE EXISTS(SELECT 1 FROM events s WHERE s.user_id=c.user_id AND s.event='session_start' AND date(s.created_at/1000,'unixepoch','+3 hours')=date(c.d,'+7 days'))) returned_d7 FROM c`;
export function analytics(db,prod,counter=null) {
 db.exec(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY,user_id INTEGER,
 event TEXT NOT NULL,created_at INTEGER NOT NULL,source TEXT NOT NULL,
 props TEXT NOT NULL DEFAULT '{}',dedup TEXT NOT NULL UNIQUE);
 CREATE INDEX IF NOT EXISTS events_user_type ON events(user_id,event,created_at)`);
 const put=db.prepare("INSERT OR IGNORE INTO events(user_id,event,created_at,source,dedup) VALUES(?,?,?,?,?)");
 const has=db.prepare("SELECT 1 FROM events WHERE dedup=?");
 const find=db.prepare("SELECT source FROM events WHERE user_id=? AND event='signup' LIMIT 1");
 const prune=db.prepare("DELETE FROM events WHERE created_at<?");
 const cleanup=()=>prune.run(Date.now()-30*DAY);
 cleanup();setInterval(cleanup,3600000).unref();
 const cookie=(req,k)=>req.headers.cookie?.match(new RegExp("(?:^|; *)"+k+"=([^;]*)"))?.[1];
 const consentKey=counter ? "replay_analytics_ym_"+counter : "replay_analytics";
 const yes=req=>cookie(req,consentKey)==="yes";
 const opts={httpOnly:true,secure:prod,sameSite:"lax",maxAge:30*DAY};
 const day=()=>Math.floor((Date.now()+3*3600000)/DAY);
 const set=(uid,event,src,k)=>{return !has.get(k) && put.run(uid,event,Date.now(),src,k).changes===1;};
 return {
   publicRoutes(app){
     app.get("/api/analytics/consent",(req,res)=>res.json({counter,choice:yes(req)?"yes":cookie(req,consentKey)==="no"?"no":null}));
     app.post("/api/analytics/consent",rateLimit({windowMs:60000,limit:120}),(req,res)=>{
       if(!["yes","no"].includes(req.body?.choice))return res.status(400).json({error:"Выберите настройку"});
       const {choice}=req.body;
       if (choice==="yes" && counter && req.body.counter!==counter)
         return res.status(409).json({error:"Обновите настройки согласия"});
       res.cookie(consentKey,choice,opts);
       if(counter)res.clearCookie("replay_analytics",{httpOnly:true,secure:prod,sameSite:"lax"});
       if(choice==="yes"){
         if(!yes(req)||!cookie(req,"replay_visitor"))res.cookie("replay_visitor",randomUUID(),opts);
         if(!yes(req)||!cookie(req,"replay_source"))res.cookie("replay_source",source(req.body.source),opts);
       }else for(const k of ["replay_visitor","replay_source"])res.clearCookie(k,{httpOnly:true,secure:prod,sameSite:"lax"});
       res.json({choice,counter});
     });
     app.post("/api/analytics/event",rateLimit({windowMs:60000,limit:180}),(req,res)=>{
       const id=cookie(req,"replay_visitor"),ev=req.body?.event;
       if(!["pageview","cta_click"].includes(ev))return res.status(400).json({error:"Неизвестное событие"});
       const fresh=yes(req)&&id&&/^[a-f0-9-]{36}$/.test(id)&&set(null,ev,source(cookie(req,"replay_source")),ev+":"+id+":"+day());
       res.json({ok:true,goal:counter&&fresh&&ev==="cta_click"?ev:undefined});
     });
   },
   player(req,uid,ev,orderId){
     if(!yes(req))return;
     const src=find.get(uid)?.source??source(cookie(req,"replay_source"));
     const prefix=ev+":"+uid;
     return set(uid,ev,src,ev==="session_start"?prefix+":"+day():ev==="order_created"?prefix+":"+orderId:prefix);
   },
   totals(){const now=Date.now();return {fullWindow:true,daily:db.prepare(dailyQuery).all(),cohort:db.prepare(cohortQuery).get(now-7*DAY,now-30*DAY),returns:db.prepare(returnsQuery).get()};}
 };
}
