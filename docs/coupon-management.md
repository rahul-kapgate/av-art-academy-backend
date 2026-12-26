# Phase 4 — Discount coupon management

Requires the enrollment migrations from Phases 1–3 (0010 and 0011).
The coupon tables already exist: coupons (rules), coupon_courses (course
assignments), coupon_redemptions (usage linked to order). No new SQL migration,
npm dependency or environment variable is needed.

## Create coupons (admin JWT)

POST /api/v1/admin/coupons

```json
{
  "code": "ART10",
  "description": "Admission offer",
  "discountType": "percentage",
  "percentageBps": 1000,
  "maxDiscountPaise": "150000",
  "minPurchasePaise": "500000",
  "scope": "selected_courses",
  "courseIds": ["<course UUID>"],
  "totalUsageLimit": 100,
  "perUserLimit": 1,
  "isActive": true,
  "validFrom": "2026-12-26T00:00:00+05:30",
  "validUntil": "2027-02-01T00:00:00+05:30"
}
```

All money is integer paise in strings: "150000" = ₹1,500. Basis points:
100 = 1%, 1000 = 10%, 10000 = 100%. For a fixed coupon use
`"discountType":"fixed","fixedDiscountPaise":"100000"` with no percentage or
cap. Code is case-insensitive, normalized to uppercase, and immutable after
creation. Use scope all_courses and omit courseIds (or use []), or
selected_courses and a nonempty courseIds array. Course existence is checked.

validFrom defaults to now; validUntil can be null (no expiry). Dates are ISO
timestamps with a time-zone offset; the start is inclusive and expiry is
exclusive. totalUsageLimit null means unlimited; perUserLimit defaults to 1.
Usage and reservations are counted in the current order environment (live in
production, test otherwise); use separate databases for production and test.

GET /api/v1/admin/coupons?status=active&search=ART&page=1&limit=20
GET /api/v1/admin/coupons/:id
PATCH /api/v1/admin/coupons/:id — update only the fields provided; courseIds
replaces the full mapping. When switching discount types explicitly null the
old type's incompatible fields. When switching to all_courses pass courseIds:[].
PATCH /api/v1/admin/coupons/:id/status — {"isActive":false}
GET /api/v1/admin/coupons/:id/redemptions?status=redeemed

There is no hard-delete API: deactivate a code instead so historical order
snapshots and redemption records remain valid. Coupon edits do not change
already-confirmed prices.

## Preview (no usage consumed)

Student JWT: POST /api/v1/courses/:courseId/coupon/validate
```json
{"couponCode":"ART10"}
```

Admin JWT: POST /api/v1/admin/coupons/validate
```json
{"userId":"<student UUID>","courseId":"<course UUID>","couponCode":"ART10"}
```

The API reads prices from the database, checks dates and scope, and returns
listPricePaise, saleDiscountPaise, manualDiscountPaise, couponDiscountPaise,
finalAmountPaise and estimated:true. Student cannot set their own price.
It does not reserve or redeem a coupon, create an order, or grant access.
Student paid checkout (including a 100% discount) uses Phase 5 checkout (see razorpay-checkout.md).

## Apply in admin enrollment

POST /api/v1/admin/enrollments
```json
{
  "userId":"<student UUID>",
  "courseId":"<course UUID>",
  "agreedPricePaise":"800000",
  "negotiationReason":"Special admission",
  "couponCode":"ART10",
  "allowCouponStack":true,
  "activateAccess":true,
  "installments":[
    {"amountPaise":"300000","dueDate":"2027-01-01"},
    {"amountPaise":"420000","dueDate":"2027-02-01"}
  ]
}
```

Example assumes catalog effective price ₹10,000, agreed ₹8,000, and 10%
coupon (₹800); final amount ₹7,200. Installment amounts must sum exactly to
the discounted final amount. A negotiated price plus coupon requires explicit
allowCouponStack true. Normal catalog sale pricing may use a coupon without
special approval. A 100% coupon makes a manual order zero-payable; no
installment schedule is allowed for it.

The coupon is locked, validated again, and redemption is committed atomically
with the confirmed manual order, even when access is pending. Failed
enrollments do not consume usage. Revocation/restore does not alter redemption.
A redeemed usage remains counted after cancellation of access. Razorpay reservation/finalization writers lock the coupon row before altering
its redemption ledger. Online checkout holds its coupon slot while the
order is still payable; see razorpay-checkout.md for pending-order limitations.
