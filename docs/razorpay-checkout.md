# Phase 5 — Razorpay checkout (backend)

Requires Phase 1–4 patches and migrations 0010, 0011. No new npm dependency
or SQL migration: use Node's built-in fetch and crypto, and existing
enrollment_orders, payments, coupon_redemptions and payment_webhook_events.

## Configuration

Add only your own credentials to an ignored .env or server secret settings.
Never commit them or expose them in frontend environment files.

```dotenv
RAZORPAY_TEST_KEY_ID=rzp_test_your_key_id
RAZORPAY_TEST_KEY_SECRET=your_test_key_secret
RAZORPAY_TEST_WEBHOOK_SECRET=your_test_webhook_secret

# Set these in production secret configuration, not client code.
RAZORPAY_LIVE_KEY_ID=rzp_live_your_key_id
RAZORPAY_LIVE_KEY_SECRET=your_live_key_secret
RAZORPAY_LIVE_WEBHOOK_SECRET=your_live_webhook_secret
```

NODE_ENV=production selects live credentials and database order environment.
Other values select test. A missing or wrong-mode key stops paid checkout
with 503. Free/manual enrollment and 100% coupon checkout remain usable
without gateway keys. Use separate test and production databases; never
switch credentials while reusing pending orders from another account.
Webhook secret is a separately chosen secret, not the API key secret.
Only the public Key ID, Razorpay order ID, currency and integer amount are
returned for Checkout. Do not put secret values in Angular/Next.js.

In the Razorpay dashboard, configure payment capture to automatic. Register
the URL in the corresponding test/live mode:
`https://api.avartacademy.in/api/v1/webhooks/razorpay`
For local development use a trusted HTTPS tunnel or a deployed test backend
using test credentials; a localhost URL is not reachable by Razorpay.
Subscribe to payment.captured, order.paid, payment.failed, refund.processed.
Use the exact webhook secret for that endpoint. If rotating a secret,
coordinate retries from the old secret (this release uses one secret per
environment, no dual-secret grace period).

## API flow

1. POST /api/v1/courses/:courseId/checkout (student JWT)

   Body: {} or {"couponCode":"ART10"}.

   Server reads current course price and coupon, stores a pending enrollment,
   immutable price snapshot and positive Razorpay intent, then creates a
   Razorpay Order with the internal order UUID as its unique receipt.
   Response data includes orderId (internal), enrollmentId, finalAmountPaise,
   paymentStatus and checkout (key, order_id, amount, currency). All prices
   are strings of integer paise except the numeric amount required by Checkout.
   Positive amounts below ₹1 are rejected before creating a local order.
   A 100% coupon produces a zero-payable confirmed order and active entitlement
   without contacting Razorpay. Free catalog courses use the free-enroll API.

   When retrying, use the same course and coupon (or omit couponCode to resume).
   The original price is locked. A different coupon on a pending checkout is
   rejected. The receipt is looked up before re-creating an external order.
   In case of uncertainty, retry/reconcile the SAME internal order rather than
   issuing a second order. An authorized payment is waiting for capture and does
   not produce new checkout options.

2. Open Razorpay Checkout in the frontend with the returned checkout object
   only when checkout is non-null. Frontend integration is Phase 6/7.

3. POST /api/v1/checkout/verify (student JWT)

```json
{
  "orderId": "<internal order UUID>",
  "razorpay_order_id": "order_example",
  "razorpay_payment_id": "pay_example",
  "razorpay_signature": "<signature returned by Checkout>"
}
```

   Uses the database-stored order ID for HMAC verification. Fetches current
   payment and order from Razorpay, validates currency, capture, exact amount,
   and fully paid order state. Never trusts amount or payment status from
   frontend. Only captured funds activate access (if not revoked, user active,
   and published/current course access rules permit it).

4. GET /api/v1/checkout/:id returns local status. POST
   /api/v1/checkout/:id/reconcile fetches gateway state, handles missed
   callbacks/webhooks and can recover a pending checkout. Admin can use
   POST /api/v1/admin/checkout/:id/reconcile instead. Use internal order UUID.

5. Signed webhooks use raw bytes before JSON parsing. Event IDs and body
   hashes are recorded, not raw payloads. Retried or out-of-order deliveries
   do not duplicate settled collections/refunds or restore revoked access.
   An unsuccessful payment attempt does not cancel/downgrade the order.
   Provider API verification is synchronous with bounded HTTP timeouts; if
   unavailable, webhook returns non-success for provider retry. Admin
   reconciliation can repair missed delivery. Admin GET /api/v1/admin/payments
   supports provider=razorpay, status and method filters.

## Important boundaries

* Razorpay Orders remain payable after checkout is abandoned. To prevent a
  late capture from bypassing coupon usage limits, a positive online order
  reserves a coupon durably until settlement (not a 15-minute auto-release).
  Coupon expiry/deactivation affects new checkouts only. This release does
  not cancel/reprice abandoned orders or automatically free pending coupon
  reservations; support must reconcile existing pending orders. Do not delete
  pending rows or release coupon slots while they remain payable.
* Manually issued refunds in Razorpay Dashboard can be reconciled (webhook or
  reconciliation endpoint). Processed refunds are recorded as separate ledger
  rows; any processed online refund revokes access, including a partial refund.
  No refund initiation API or automatic refund on course/account changes.
  Existing paid but revoked access is restored only by admin when a confirmed
  purchase has a fully settled balance and previously started access.
* If payment arrives after course expiry, archival, revocation, or student
  deletion, funds are recorded but access is not silently granted; admin
  must reconcile the outcome (including refund if appropriate).
* No card, bank details, signatures or raw webhook payloads stored. In-app
  failed attempt history is not a replacement for the Razorpay dashboard.
* Live payments have not been tested against real credentials. Test end-to-end
  in Razorpay test mode before enabling live checkout.
