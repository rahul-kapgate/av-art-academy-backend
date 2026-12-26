# Phase 3 — Installments and offline receipts

Run `npm run db:migrate` before starting the server. Migration 0011 adds a
unique transfer-reference index for successful offline UPI/bank collections
within each deployment environment. No external payment service or new
environment settings are needed.

All admin endpoints require an admin JWT. Monetary amounts are strings of
integer paise: ₹8,000 = "800000". Dates are India calendar dates (YYYY-MM-DD);
a due date is inclusive, so an unpaid balance is overdue starting the next
day in Asia/Kolkata.

## Create an enrollment with installments

POST /api/v1/admin/enrollments

```json
{
  "userId": "<student UUID>",
  "courseId": "<course UUID>",
  "agreedPricePaise": "800000",
  "negotiationReason": "Special admission price",
  "activateAccess": true,
  "installments": [
    {"amountPaise": "300000", "dueDate": "2027-01-01"},
    {"amountPaise": "200000", "dueDate": "2027-02-01"},
    {"amountPaise": "300000", "dueDate": "2027-03-01"}
  ]
}
```

The sum must equal the agreed price. Plans require 2–120 positive amounts,
ordered by due date. The enrollment, order and schedule are atomic.
Alternatively POST /api/v1/admin/enrollment-orders/:orderId/installments
with just the installments array wrapped in an object to convert a full
manual order before any payment records exist.

## Record a payment that has actually been received

POST /api/v1/admin/enrollment-orders/:orderId/payments

```json
{
  "paymentId": "<new UUID generated once per receipt>",
  "installmentId": "<installment UUID>",
  "amountPaise": "100000",
  "method": "upi",
  "offlineReference": "UTR123456",
  "paidAt": "2027-01-01T10:00:00+05:30"
}
```

Use the actual receipt date/time (not in the future). Methods: cash, upi,
bank_transfer, other. UPI and bank transfers require a genuine unique
transaction reference; references are normalized case-insensitively.
Generate one paymentId per receipt and reuse the exact body if retrying.
Identical retries return 200 instead of a second collection. An incompatible
retry, duplicate transfer reference or overpayment returns 409.
Full manual orders omit installmentId. Installment orders require it; split
one payment between installments outside this release only after defining
an atomic allocation model (do not fabricate transaction references).
This is a ledger entry, not a charge or automatic verification of funds.

## Monitor dues and manage access

* GET /api/v1/admin/enrollment-orders/:orderId — balances, installments,
  entitlement, receipts.
* GET /api/v1/admin/installments?status=overdue — outstanding, overdue items.
* PATCH /api/v1/admin/enrollment-orders/:orderId/installments/:installmentId/due-date
  with {"dueDate":"2027-02-15"} — move an unpaid due date without changing
  installment order.
* GET /api/v1/admin/payments — paginated payment history.
* Existing enrollment responses also expose installment balances.

Use existing PATCH /api/v1/admin/enrollments/:id/revoke or /restore for access.
Overdue balances do NOT automatically revoke access. Recording a receipt
does NOT automatically activate or restore access. Paid installments cannot
be rescheduled. Receipts cannot be edited/deleted; refund/correction handling,
coupons, Razorpay and the Angular admin UI are future phases.
