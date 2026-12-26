# Enrollment APIs — Phases 2–5

Requires migration `0010_enrollment_foundation.sql` from Phase 1. Phase 3 additionally requires migration `0011_offline_payment_reference.sql`.
No new npm dependencies or environment variables. Swagger documents
the endpoints under Enrollment Management.

## Admin
All paths below are prefixed by `/api/v1/admin/enrollments` and require an admin
JWT. GET /students searches only active student accounts by name/email; GET /
lists enrollments with pagination, search, courseId, userId, source and effective
access status filters. GET /:id includes the order snapshots and derived balances.

POST / creates an entitlement and a confirmed agreed-price order in one
transaction. It does NOT create any payment receipt. Example:

```json
{"userId":"<student UUID>","courseId":"<course UUID>","agreedPricePaise":"800000","negotiationReason":"Special admission price","activateAccess":true}
```

Prices are decimal strings in paise. If omitted, the agreed price is the current
effective catalog price. Zero is allowed for complimentary manual access. A
reduction requires a reason. An optional installment schedule is supported (see installment-payments.md).
Optional couponCode plus explicit allowCouponStack (if negotiated) is supported; see coupon-management.md. The explicit activateAccess boolean lets the admin grant
access or leave it pending. A pending entitlement starts at activation using the
course's access rules at that time. No automatic renewal is included.

PATCH /:id/activate activates a pending free/manual enrollment.
PATCH /:id/revoke accepts {"reason":"..."} and changes only access.
PATCH /:id/restore restores revoked free/manual access if validity permits.
PATCH /:id/extend accepts {"expiresAt":"2027-12-31T18:29:59Z"}; it only extends
a started, finite enrollment and leaves its revocation state unchanged.
Expired active enrollments become active upon extension; revoked ones need
explicit restoration. Revocation reason is current-state metadata, not an
immutable event history. Pending paid-purchase activation requires verified checkout reconciliation.
A previously started, fully paid purchase can be restored explicitly by admin, not after refund.

## Student
POST /api/v1/courses/:courseId/enroll takes no body and requires a student JWT.
Only published public free courses can be self-enrolled in. An existing active
free entitlement is returned idempotently. A revoked or expired entitlement
cannot be bypassed by retrying. GET /api/v1/me/enrollments and GET
/api/v1/me/enrollments/:courseId return only the current student's records.
The order state and paymentStatus are separate. Amounts are strings in paise.

## Operational boundaries
Free and manual creation serialize per student and course, then commit the
entitlement and order atomically. Existing accounts pending deletion and
non-student targets cannot receive access. Order environment is live when
NODE_ENV=production, test otherwise; use separate databases for production
and test. Offline receipts are supported in Phase 3; Razorpay checkout is supported in Phase 5 (see razorpay-checkout.md).
No authorization is attached to content delivery endpoints yet; restricted
resources retain their existing fail-closed behavior.
Next: UI and learning-access integration.
