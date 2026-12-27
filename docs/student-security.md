# Phase 10.4 — Password and device management

Requires Phase 10.3. No new migration, npm package or environment variable.

- `GET /api/v1/me/security` — password status and signed-in devices.
- `POST /api/v1/me/security/password` — `currentPassword`, `newPassword`, `confirmPassword`. Revokes every session, pending reset and OTP, then emails the student.
- `DELETE /api/v1/me/security/sessions/:sessionId` — signs out one other device.
- `POST /api/v1/me/security/sessions/revoke-others` — signs out every device except this one.
- `POST /api/v1/auth/logout/all` — existing endpoint; signs out every device.

A revoked device loses API access on its next request. Device labels come from the user agent and are for display only. "Last active" is the last sign-in or token refresh. Google-only accounts have no password to change.
