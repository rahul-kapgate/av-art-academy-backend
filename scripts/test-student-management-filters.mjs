import test from "node:test";
import assert from "node:assert/strict";
import {studentQuery} from "../src/modules/students/student.validation.js";
test("defaults and typed pagination", () => {
  assert.deepEqual(studentQuery.parse({}), {page:1,limit:20,search:""});
  assert.equal(studentQuery.parse({page:"2",limit:"100",search:"  a  "}).search,"a");
});
test("all supported filters, IST date bounds and literal search", () => {
  const q=studentQuery.parse({courseId:"00000000-0000-4000-8000-000000000001",accountStatus:"pending_deletion",enrollmentStatus:"active_access",from:"2026-12-26",to:"2026-12-26",search:"%_"});
  assert.equal(studentQuery.parse({accountStatus:"suspended"}).accountStatus,"suspended");
  assert.equal(q.search,"%_");assert.equal(q.from,q.to);
});
test("rejects invalid dates, status, pagination, IDs and unrecognized query fields", () => {
  for(const q of [{page:0},{limit:101},{accountStatus:"unknown"},{enrollmentStatus:"unknown"},{courseId:"bad"},{from:"2026-02-30"},{from:"2026-12-27",to:"2026-12-26"},{search:["x","y"]},{sort:"raw"}])
    assert.equal(studentQuery.safeParse(q).success,false,JSON.stringify(q));
});
