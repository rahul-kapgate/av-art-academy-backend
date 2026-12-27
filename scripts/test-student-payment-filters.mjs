import test from "node:test";
import assert from "node:assert/strict";
import { paymentQuery, installmentQuery } from "../src/modules/payments/payment.validation.js";
const userId = "00000000-0000-4000-8000-000000000001";
for (const [name, schema] of [["payments",paymentQuery],["installments",installmentQuery]]) {
  test(name+" accept exact optional userId with standard filters", () => {
    assert.equal(schema.parse({userId,page:"2",limit:"10"}).userId,userId);
    assert.equal(schema.parse({}).userId,undefined);
    assert.equal(schema.parse({userId,courseId:userId,orderId:userId}).courseId,userId);
  });
  test(name+" reject invalid or ambiguous IDs", () => {
    for(const invalid of ["", "not-a-uuid", [userId,userId], "%"]) assert.equal(schema.safeParse({userId:invalid}).success,false);
  });
}
