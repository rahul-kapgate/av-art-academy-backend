# Enrollment foundation — phase 1

Apply the tracked migration with `npm run db:migrate`. It adds eight tables only;
existing course prices, course access settings and imported learning content are
not changed. No Razorpay keys, API routes, admin screens or new dependencies are
needed for this phase. Run `node --test scripts/test-enrollment-pricing.mjs`.

## Relationships

- course_enrollments: one entitlement per non-deleted student/course pair.
  User, granting admin and revoking admin references use SET NULL. Courses with
  enrollment history cannot be hard-deleted.
- enrollment_orders: price snapshot linked to an entitlement. One pending order
  per entitlement; multiple historical orders permit a later renewal design.
- installments: expected payment schedule per order; number and due date.
- payments: collection intents/receipts and separate refund entries linked to
  their original collection; optional installment association. Environment and
  order must match; an installment must belong to the same order.
- coupons: normalized uppercase code, fixed paise or percentage basis points
  (10% = 1000), optional cap, minimum purchase, validity, usage limits and scope.
- coupon_courses: FK-backed many-to-many mapping for selected-course coupons.
- coupon_redemptions: one coupon reservation per order, including expiry and
  redeemed/released lifecycle.
- payment_webhook_events: event identity, payload SHA-256 hash, processing state
  and retries. No unfiltered webhook body or payment credentials.

All tables have RLS and no direct privileges for PUBLIC, anon or authenticated.
The Express backend accesses them with its existing server database connection.

## Pricing rules

Existing course priceAmount/salePriceAmount are whole INR rupees (unchanged).
New financial columns are bigint paise; ₹10,000 = 1,000,000 paise.
At API boundaries return decimal strings for amounts. The backend alone reads
the course price, computes discounts and persists the snapshot.

List price - sale discount - manual discount - coupon discount = final price.
Admin can negotiate any price between zero and the current effective catalog
price. A reason is required for a discount; stacking a coupon with a manual
discount requires explicit admin approval. Percentage calculations round down
to the nearest paise, and discounts never exceed the subtotal. A 100% coupon
makes an online purchase zero-payable; no gateway transaction is necessary.
Free and paid self-enrollment cannot use installments.

## Access and due dates

Pending entitlements have no access. Activate only using the future authorized
service. For online purchases, start access only after a fully captured verified
payment (or an approved zero-payable order). Admin may activate a manual
enrollment before full payment. Access start and expiry are stored when
activated: lifetime = null, duration = exact 24-hour days from start, fixed date
= course end timestamp. Expiry is derived (not persisted as a changing status).

Installments use DATE (YYYY-MM-DD) interpreted in Asia/Kolkata. The due date is
inclusive; outstanding payments become overdue from the following calendar day.
An overdue installment does NOT change access. Admin can revoke or restore it.
Pending and failed payments don't count toward balances; succeeded refunds
reduce the received total. Store no changing balance or overdue flag; derive
them from the ledger with the helpers. Never delete settled receipts just to
correct a balance. Test and live databases should be separate; the environment
column additionally prevents mixed-mode payment/order associations.

## Invariants required of future transactional services

The schema enforces row constraints, amount arithmetic, foreign keys,
uniqueness and mode isolation. Cross-row and authorization rules are not
provided by this migration alone. Later phases MUST:
- Lock the user/course/enrollment/order as needed; check role, active user,
  published/eligible course and legitimate manual price approval. Reuse the
  entitlement and prevent duplicate or overlapping purchase orders. Ensure an
  online entitlement is not activated on authorization or client success alone.
- Configure one server-selected gateway environment per deployment. Verify
  checkout signatures, order, amount, currency, captured state, raw webhook
  signature and event identity. Reconcile failed/ambiguous attempts before
  starting another gateway collection. Use a collection intent per gateway order
  and reconcile attempts to that intent; do not create a second settled receipt.
- Lock orders when writing installments or payments, ensure only manual orders
  have installment schedules, ensure the schedule matches final amount, and
  allocate collections to the correct installment. Prevent overcollection
  (record unavoidable gateway overpayment for reconciliation) and refunds beyond
  their original settled collection. Refunds must reference a succeeded
  collection and preserve its installment and provider. Keep price snapshots
  and settled financial records immutable via the service.
- Verify coupon scope and limits while locking the coupon; reserve and consume
  usage in the same transaction as order creation/confirmation. Count valid
  reservations plus redemptions, join through enrollment for per-student usage.
  On timeout, reconcile gateway state before releasing coupon reservations.
  Preserve coupon order price/code snapshots on edits to coupon configuration.
- Guard access independently of payments; use a course-scoped authorization
  middleware in later phases. User deletion leaves non-identifying financial
  history; never write names/emails/card data into payment metadata or reasons.
