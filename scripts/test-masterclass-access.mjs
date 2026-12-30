import test from "node:test";
import assert from "node:assert/strict";
import {privateLink,studentView} from "../src/modules/masterclass/access.js";
import {manualCreate} from "../src/modules/enrollment/enrollment.validation.js";
const m={status:"published",startsAt:new Date(2000),endsAt:new Date(3000),meetingUrl:"https://meeting",recordingUrl:"https://replay",slidesUrl:"https://slides"};
const e={userId:"student",startsAt:new Date(0),status:"active",expiresAt:new Date(5000)};
test("active student has immediate access, links never in list",()=>{
  assert.equal(privateLink(m,e,"join",new Date(1)),m.meetingUrl);
  assert.ok(!JSON.stringify(studentView(m,e,new Date(1))).includes("https://"));
  assert.equal(privateLink(m,e,"join",m.endsAt),null);
  for(const k of ["slides","replay"]){
    assert.equal(privateLink(m,e,k,new Date(2999)),null);
    assert.ok(privateLink(m,e,k,m.endsAt));
    assert.equal(privateLink(m,e,k,e.expiresAt),null);
  }
});
test("access denied for inactive students and unpublished sessions",()=>{
  for(const status of ["pending","revoked"])assert.equal(privateLink(m,{...e,status},"join",new Date(2)),null);
  for(const status of ["draft","cancelled","archived"])assert.equal(privateLink({...m,status},e,"join",new Date(2)),null);
});
test("manual enrollment requires exactly one target",()=>{
  const id="c24d0874-67bf-4113-95ad-3a34fb60fb7b",input={userId:id,activateAccess:true};
  assert.equal(manualCreate.safeParse(input).success,false);
  assert.equal(manualCreate.safeParse({...input,masterclassId:id}).success,true);
  assert.equal(manualCreate.safeParse({...input,masterclassId:id,courseId:id}).success,false);
});
