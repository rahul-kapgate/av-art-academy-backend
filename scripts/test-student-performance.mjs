import test from "node:test";
import assert from "node:assert/strict";
import { performanceQuery, performanceTestsQuery } from "../src/modules/performance/performance.validation.js";

const courseId = "8AA3C69B-158F-4BE7-A475-99FC8DE548D2";
test("performance filters have safe defaults", () => {
  assert.deepEqual(performanceQuery.parse({}),{type:"all"});
  assert.deepEqual(performanceTestsQuery.parse({courseId,type:"pyq",page:"2"}),
    {courseId:courseId.toLowerCase(),type:"pyq",page:2,limit:10});
});
test("students cannot request another user or an unsupported filter", () => {
  for (const input of [{userId:courseId},{type:"admin"},{courseId:"1"}]) assert.equal(performanceQuery.safeParse(input).success,false);
  for (const input of [{limit:"51"},{page:"0"},{limit:"x"}]) assert.equal(performanceTestsQuery.safeParse(input).success,false);
});
