import assert from "node:assert/strict";
import { test } from "node:test";
import { adminHarness } from "./fixtures/admin.mjs";
import { chatModules, USER } from "./fixtures/chat.mjs";
import { readFileSync } from "node:fs";

test("admin settings enforce bounds, allowed fields and authorization", async () => {
  const h = adminHarness(), path = "/api/admin/settings";
  const {defaults} = h.load("src/features/admin/services/settings.ts");
  h.tables.admin_settings = [{singleton:true,storage_ceiling:20971520,...defaults}];
  let limit = 20971520;
  h.db.storage.getBucket = async () => ({data:{public:false,file_size_limit:limit,allowed_mime_types:["application/pdf"]}});
  h.db.storage.updateBucket = async (id, options) => {
    assert.equal(id,"documents");
    assert.equal(options.public,false);
    assert.deepEqual([...options.allowedMimeTypes],["application/pdf"]);
    limit=options.fileSizeLimit;
    return {error:null};
  };
  const route = h.load("src/app/api/admin/settings/route.ts");
  for (const values of [{pdf_mib:21},{pdf_mib:0},{chat_rate:11},{chat_rate:1.2},{enabled:"true"},{language:"de"},{singleton:false}]) {
    assert.equal((await route.PUT(h.request(path,"PUT",{...defaults,...values}))).status,400);
  }
  const settings = {...defaults,maintenance:true,pdf_mib:2,chat_rate:3,language:"ar",documents:false};
  assert.equal((await route.PUT(h.request(path,"PUT",settings))).status,200);
  assert.deepEqual(await (await route.GET(h.request(path))).json(),settings);
  assert.equal(limit,2*1048576);
  const set = pdf_mib => route.PUT(h.request(path,"PUT",{...settings,pdf_mib}));
  assert.equal((await set(10)).status,200);
  assert.equal(limit,10*1048576);
  limit=4*1048576; // Plafond resserré séparément dans Storage.
  assert.equal((await set(20)).status,200);
  assert.equal(limit,4*1048576);
  h.db.storage.updateBucket = async () => ({error:{message:"fixture"}});
  assert.equal((await set(1)).status,503);
  assert.equal(h.tables.admin_settings[0].pdf_mib,20);
  assert.equal(h.tables.admin_settings[0].storage_lock_until,null);
  h.userId = null;
  assert.equal((await route.PUT(h.request(path,"PUT",defaults))).status,401);
});

test("feedback reads and edits the signed-in user's vote and rejects forged ownership", async () => {
  const origin="https://app.example.test";
  let vote=null;
  const db={auth:{getClaims:async()=>({data:{claims:{sub:USER}}})}, rpc:async(name,args)=>{
    assert.equal(name,"answer_vote");
    if (args.answer !== USER) return {data:null};
    if (args.vote!==null) vote=args.vote;
    return {data:{vote}};
  }};
  const route=chatModules({"@/lib/auth/server":{},"@/lib/supabase/privileged":{},"@/lib/supabase/server":{createClient:async()=>db}}, {APP_ORIGIN:origin})("src/app/api/chat/feedback/route.ts");
  const send=body=>route.POST(new Request(origin+"/api/chat/feedback",{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)}));
  for(const value of [true,false]) assert.deepEqual(await (await send({id:USER,vote:value})).json(),{vote:value});
  assert.deepEqual(await (await send({id:USER})).json(),{vote:false});
  assert.equal((await send({id:USER,actor:USER})).status,400);
  assert.equal((await send({id:USER.replace("1","2"),vote:true})).status,404);
});

test("SQL ownership, storage, notifications and distributed limits use server settings",()=>{
  const sql=readFileSync(new URL("../database/migrations/006_admin_settings_feedback.sql",import.meta.url),"utf8");
  assert.equal((sql.match(/WHERE actor=auth.uid\(\) AND answer_id=answer/g)??[]).length,2);
  assert.match(sql,/maintenance AND p.role<>'admin'/);
  assert.match(sql,/limits.request_count>=\(SELECT chat_rate/);
  assert.doesNotMatch(sql,/UPDATE\s+storage\.buckets|private\.apply_pdf_limit/i);
  assert.doesNotMatch(sql,/AS \$\s*$/m);
  const migration = n => readFileSync(new URL("../database/migrations/"+n,import.meta.url),"utf8").replaceAll("\r\n","\n");
  const reserve = source => source.match(/CREATE OR REPLACE FUNCTION public\.reserve_chat_request[\s\S]*?\$\$;/)[0];
  assert.equal(reserve(sql).replace("(SELECT chat_rate FROM public.admin_settings)","10"),reserve(migration("004_chat_request_limits.sql")));
  const analytics = migration("005_admin_analytics_notifications.sql");
  assert.match(analytics,/record_question_event\(actor_id uuid, event_id uuid, submitted timestamptz\)/);
  assert.match(analytics,/PRIMARY KEY \(actor, request_id\)/);
  assert.match(sql,/BEFORE INSERT ON private.admin_notices/);
});
