# Phase 10.5 — Student payments and installment history

Requires Phase 10.4. No new migration, npm package or environment variable. All endpoints are read-only and limited to the signed-in student.

- `GET /api/v1/me/payments` — totals, next installment, and every order with its installments.
- `GET /api/v1/me/payments/transactions?page=1&limit=10` — completed payments and refunds.
- `GET /api/v1/me/payments/:paymentId/receipt` — receipt data for one completed payment.

Amounts are integer paise strings. Installments become overdue the day after the due date in Asia/Kolkata, as in the admin panel. Only the current payment environment (test or live) is shown.

A refunded online purchase shows zero due. The admin student summary still reports its ledger outstanding amount, so these two figures can differ for refunded orders.

Receipt numbers are derived from the payment date and ID. The receipt is a payment acknowledgement, not a GST invoice. Online payment of installments is not included.
