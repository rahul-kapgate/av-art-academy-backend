import { test } from "node:test";
import assert from "node:assert/strict";
import { pyqResultQuery } from "../src/modules/pyq/results/pyq-results.validation.js";
import { resultQuery } from "../src/modules/mock-test/results/mock-results.validation.js";
test("PYQ filters accept year, day, paper and unspecified day",()=>{
  const paperId="00000000-0000-4000-8000-000000000001";
  const query=pyqResultQuery.parse({year:"2008",examDay:"2",paperId});
  assert.equal(query.year,2008);assert.equal(query.examDay,2);assert.equal(query.paperId,paperId);
  assert.equal(pyqResultQuery.parse({examDay:"none"}).examDay,"none");
});
test("wrong module filters and invalid dates or days are rejected",()=>{
  for(const q of [{year:"1899"},{year:"2201"},{examDay:"0"},{examDay:"32"},{examDay:"bad"},{bankId:"00000000-0000-4000-8000-000000000001"},{from:"2026-02-30"},{from:"2026-12-28",to:"2026-12-27"}])
    assert.equal(pyqResultQuery.safeParse(q).success,false);
  assert.equal(resultQuery.safeParse({year:"2008"}).success,false);
});
