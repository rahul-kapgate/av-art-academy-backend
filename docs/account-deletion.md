# Phase 10.7 — Account deletion and recovery on the website

Requires Phase 10.6. No new migration, npm package or environment variable. The existing deletion APIs are unchanged:

- `POST /api/v1/auth/account-deletion/request` — sends an OTP.
- `POST /api/v1/auth/account-deletion/verify` — schedules deletion and signs out every device.
- `POST /api/v1/auth/account-deletion/cancel` — recovers the account using the token returned by email or Google sign-in.

Changes: request and verify limits now apply per student instead of per IP address, and `GET /api/v1/me/security` returns `deletionRecoveryDays` (from `ACCOUNT_DELETION_RECOVERY_DAYS`, default 30).

## Required scheduled jobs

Accounts are only removed when this job runs. Run both daily with the backend environment:

```sh
npm run account-deletion:process
npm run storage:cleanup
```

Run them in this order, so pictures of deleted accounts are removed in the same run. Payment and test records are kept without the student's identity.
