import {test} from "node:test";
import assert from "node:assert/strict";
import {parseCsv,validateRows,runImport} from "./import-course-reviews.mjs";
const csv='id,course_id,user_id,rating,review_text,is_approved,created_at,updated_at,status,show_on_home\r\n1,1,7,5,"Good, ""nice""\nlesson",true,2026-03-28 05:12:11.885851+00,2026-03-29 04:37:20.587+00,approved,true\r\n';
const cid="12345678-1234-4234-8234-123456789abc",uid="12345678-1234-4234-8234-123456789abd";
const rows=validateRows(parseCsv(csv));
test("CSV handles quoted commas, quotes and newlines",()=>assert.equal(rows[0].review_text,'Good, "nice"\nlesson'));
test("reject inconsistent source, invalid rating and duplicate reviewer",()=>{
  assert.throws(()=>validateRows(parseCsv(csv.replace("approved,true","pending,true"))));
  assert.throws(()=>validateRows(parseCsv(csv.replace("1,1,7,5","1,1,7,9"))));
  assert.throws(()=>validateRows([parseCsv(csv)[0],{...parseCsv(csv)[0],id:"2"}]));
});
function fake({existing=[],users=[{id:uid,email:"student@example.invalid"}]}={}){
  const writes=[];
  return {writes,query:async(sql,args)=>{
    if(sql.startsWith("SELECT u.id"))return{rows:users};
    if(sql.startsWith("SELECT id FROM public.courses"))return{rows:[{id:cid}]};
    if(sql.startsWith("SELECT id,course"))return{rows:existing};
    if(sql.startsWith("INSERT")){writes.push(args);return{rows:[]};}
    throw Error("Unexpected SQL");
  }};
}
test("check doesn't write, apply preserves legacy fields",async()=>{
  const c=fake();const check=await runImport(c,rows,{1:cid},{7:uid});
  assert.equal(check.ready,1);assert.equal(c.writes.length,0);
  const applied=await runImport(c,rows,{1:cid},{7:uid},{apply:true});
  assert.equal(applied.inserted,1);assert.deepEqual(c.writes[0],[cid,uid,5,rows[0].review_text,"approved",true,"1",rows[0].created_at,rows[0].updated_at]);
});
test("unmapped or duplicate email never inserts",async()=>{
  const c=fake();
  const result=await runImport(c,rows,{1:cid},{},{apply:true,legacyUsers:[{id:"7",email:"Student@example.invalid"},{id:"8",email:"student@example.invalid"}]});
  assert.equal(result.unresolved.length,1);assert.equal(c.writes.length,0);
});
test("reruns skip matching ownership and refuse conflicting ownership",async()=>{
  const c=fake({existing:[{id:"x",course_id:cid,user_id:uid,legacy_id:"1"}]});
  assert.equal((await runImport(c,rows,{1:cid},{7:uid},{apply:true})).matching,1);assert.equal(c.writes.length,0);
  const conflict=fake({existing:[{id:"x",course_id:cid,user_id:uid,legacy_id:null}]});
  assert.equal((await runImport(conflict,rows,{1:cid},{7:uid},{apply:true})).conflicts.length,1);assert.equal(conflict.writes.length,0);
});
