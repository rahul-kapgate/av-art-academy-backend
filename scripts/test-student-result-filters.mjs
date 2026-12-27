import test from "node:test";
import assert from "node:assert/strict";
import {resultQuery} from "../src/modules/mock-test/results/mock-results.validation.js";
import {pyqResultQuery} from "../src/modules/pyq/results/pyq-results.validation.js";
import {studentLiveQuery} from "../src/modules/students/student.validation.js";
const id="00000000-0000-4000-8000-000000000001";
for(const [name,schema] of [["mock",resultQuery],["pyq",pyqResultQuery]]){
  test(name+" supports exact optional student UUID",()=>{
    assert.equal(schema.parse({userId:id,courseId:id,page:"2",status:"submitted"}).userId,id);
    assert.equal(schema.parse({}).userId,undefined);
    for(const userId of ["%", "invalid", "", [id,id]])assert.equal(schema.safeParse({userId}).success,false);
  });
}
test("live student history validates filters and rejects query-level user overrides",()=>{
  assert.equal(studentLiveQuery.parse({courseId:id,status:"expired",from:"2026-12-26",to:"2026-12-26"}).status,"expired");
  for(const q of [{userId:id},{status:"bad"},{courseId:"bad"},{limit:101},{from:"2026-02-30"},{from:"2026-12-27",to:"2026-12-26"}])assert.equal(studentLiveQuery.safeParse(q).success,false);
});
