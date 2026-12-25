#artisticvicky-v3-backend

## Account deletion

Apply the versioned migration with `npm run db:migrate` before deploying the
updated API. Existing accounts default to active. Optional environment variable:
`ACCOUNT_DELETION_RECOVERY_DAYS=30` (default 30). Existing OTP configuration is reused.

1. Authenticate as a student, then POST `/api/v1/auth/account-deletion/request`
   with the bearer access token. The response includes a requestId; email contains the OTP.
2. POST `/api/v1/auth/account-deletion/verify` with the same bearer token and
   JSON `{"requestId":"<request UUID>","otp":"123456"}`. All sessions are revoked and
   the account is scheduled for deletion. Clear client-side session data.
3. During the recovery period, valid email/password or linked Google credentials
   return HTTP 409 `ACCOUNT_PENDING_DELETION` with data.recoveryToken (10 minutes).
   POST `/api/v1/auth/account-deletion/cancel` with `{"recoveryToken":"<token>"}`
   only after the user explicitly confirms recovery. Sign in again after success.
   A password reset does not cancel deletion.
4. Configure a private scheduled task (e.g. a daily cron job) to run
   `npm run account-deletion:process` with the backend environment. This is a
   one-shot command, not an HTTP route. Each run processes up to 100 due accounts;
   schedule more frequent runs if needed. Running before the deadline does not
   delete pending accounts. Course owners and admin accounts are excluded.

Existing PostgreSQL foreign keys cascade removal of OTPs, sessions and password
reset records. Course ownership remains RESTRICT. When mock/PYQ/live attempt tables
are introduced, use nullable user_id with ON DELETE SET NULL if anonymous attempt
records should be retained; remove identifying data from retained records.
No attempt tables are created by this migration. External profile/media objects
are not removed by the database job and need a separate cleanup policy if added.

## Course modules

Run `npm run db:migrate` before deploying this feature. The migration creates
`modules` and `course_modules`, seeds Resources, Mock Tests, PYQ Tests, Video
Lessons and Live Tests, and protects direct Data API access. Existing and new
courses initially have no enabled modules. Choose the modules per course in
the admin panel.

- GET /api/v1/admin/modules — catalog (admin only)
- GET /api/v1/admin/courses/:id/modules — complete configuration (admin only)
- PUT /api/v1/admin/courses/:id/modules — save all selections and their order
  (admin only)
- GET /api/v1/courses/:id/modules — enabled metadata on a published public course

Use the catalog or configuration GET to discover module UUIDs before saving.
The PUT takes `{"modules":[{"moduleId":"<uuid>","isEnabled":true,"displayOrder":1}, ...]}`;
include every catalog module once and assign unique consecutive positions.
Disabling a module retains its assignment and future content.

To register new module types, create a versioned seed migration with a stable
slug. Module types do not automatically implement content or frontend pages.
Future content endpoints must call `requireEnabledCourseModule` and enforce
course publication and enrollment/access separately. None of these endpoints
provides course content or grants enrollment.
