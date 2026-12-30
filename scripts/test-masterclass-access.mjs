import test from "node:test";
import assert from "node:assert/strict";
import {privateLink,studentView} from "../src/modules/masterclass/access.js";
import {manualCreate} from "../src/modules/enrollment/enrollment.validation.js";

const m={status:"published",startsAt:new Date("2026-12-31T11:30:00Z"),endsAt:new Date("2026-12-31T13:00:00Z"),meetingUrl:"https://meeting",recordingUrl:"https://replay",slidesUrl:"https://slides"};
const opensAt=new Date("2026-12-31T11:20:00Z");
const justBefore=new Date(opensAt.getTime()-1);
const e={userId:"student",startsAt:new Date("2026-12-01T00:00:00Z"),status:"active",expiresAt:new Date("2027-01-31T00:00:00Z")};

test("meeting is locked until exactly ten minutes before start; list never exposes URLs",()=>{
  const locked=studentView(m,e,justBefore);
  assert.deepEqual(locked.joinOpensAt,opensAt);
  assert.equal(locked.join,false);
  assert.equal(privateLink(m,e,"join",justBefore),null);
  assert.equal(privateLink(m,e,"join",new Date("2026-12-31T10:00:00Z")),null);
  assert.equal(studentView(m,e,opensAt).join,true);
  assert.equal(privateLink(m,e,"join",opensAt),m.meetingUrl);
  assert.equal(privateLink(m,e,"join",m.startsAt),m.meetingUrl);
  assert.equal(privateLink(m,e,"join",new Date(m.endsAt.getTime()-1)),m.meetingUrl);
  assert.equal(privateLink(m,e,"join",m.endsAt),null);
  assert.equal(studentView(m,e,m.endsAt).joinOpensAt,null);
  for(const now of [justBefore,opensAt,m.startsAt,m.endsAt]){
    assert.ok(!JSON.stringify(studentView(m,e,now)).includes("https://"));
  }
});
test("recording and slides remain available only after the session and before access expiry",()=>{
  for(const k of ["slides","replay"]){
    assert.equal(privateLink(m,e,k,new Date(m.endsAt.getTime()-1)),null);
    assert.ok(privateLink(m,e,k,m.endsAt));
    assert.equal(privateLink(m,e,k,e.expiresAt),null);
  }
});
test("access denied for inactive students, missing links and unpublished sessions",()=>{
  for(const status of ["pending","revoked"]){
    assert.equal(privateLink(m,{...e,status},"join",opensAt),null);
    assert.equal(studentView(m,{...e,status},opensAt).joinOpensAt,null);
  }
  for(const status of ["draft","cancelled","archived"]){
    assert.equal(privateLink({...m,status},e,"join",opensAt),null);
    assert.equal(studentView({...m,status},e,opensAt).joinOpensAt,null);
  }
  assert.equal(privateLink(m,{...e,expiresAt:opensAt},"join",opensAt),null);
  assert.equal(privateLink({...m,meetingUrl:null},e,"join",opensAt),null);
  assert.equal(studentView({...m,meetingUrl:null},e,opensAt).joinOpensAt,null);
});
test("manual enrollment requires exactly one target",()=>{
  const id="c24d0874-67bf-4113-95ad-3a34fb60fb7b",input={userId:id,activateAccess:true};
  assert.equal(manualCreate.safeParse(input).success,false);
  assert.equal(manualCreate.safeParse({...input,masterclassId:id}).success,true);
  assert.equal(manualCreate.safeParse({...input,masterclassId:id,courseId:id}).success,false);
});
