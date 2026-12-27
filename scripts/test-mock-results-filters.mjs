import { test } from "node:test";
import assert from "node:assert/strict";
import { resultQuery } from "../src/modules/mock-test/results/mock-results.validation.js";

test("defaults and typed pagination", () => {
  assert.deepEqual(resultQuery.parse({}), {page:1,limit:20,search:""});
  assert.deepEqual(resultQuery.parse({page:"2",limit:"10",search:"  Rahul  "}), {page:2,limit:10,search:"Rahul"});
});
test("valid course and bank filters and inclusive date range", () => {
  const id="00000000-0000-4000-8000-000000000001";
  assert.equal(resultQuery.parse({courseId:id,bankId:id,from:"2026-12-27",to:"2026-12-27",status:"expired"}).courseId,id);
});
test("rejects malformed values, unknown filters and inverted dates", () => {
  for (const query of [
    {page:"0"}, {limit:"101"}, {limit:"1.5"}, {status:"draft"}, {courseId:"bad"},
    {bankId:"bad"}, {from:"2026-02-30"}, {from:"2026-12-28",to:"2026-12-27"},
    {search:["a","b"]}, {search:"a".repeat(256)}, {extra:"value"},
  ]) assert.equal(resultQuery.safeParse(query).success,false,JSON.stringify(query));
});
