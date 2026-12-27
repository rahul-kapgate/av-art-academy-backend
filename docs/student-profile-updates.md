# Phase 10.3 — Profile Information Updates

Requires Phase 10.1 and migration `0018_student_profile_updates.sql`. No new npm packages or environment variables.
Apply the migration before starting the updated backend.

- `PATCH /api/v1/me/profile` — name and/or mobile. Mobile is unique contact information in E.164 format, not a login method. It is not verified by SMS. `null` removes it.
- `PUT /api/v1/me/profile/picture` — raw JPG, PNG or WebP body, 5 MB maximum, 128 px minimum. Saved as a private 512 × 512 WebP in ImageKit under `/users/avatars/<user-id>/`, without EXIF data.
- `DELETE /api/v1/me/profile/picture` — removes an uploaded or Google picture.
- `POST /api/v1/me/profile/email/request` — new email and current password; sends an OTP to the new address.
- `POST /api/v1/me/profile/email/verify` — changes the login email, revokes all sessions and pending password resets, and notifies the old address.

Existing OTP settings apply (expiry, resend cooldown, maximum attempts), with five requests per hour. A new request or a password change invalidates earlier codes. Google-only accounts cannot change email because they have no password to confirm.

`GET /me/profile` returns a signed picture URL valid for five minutes; do not store it. Login responses still return only the Google picture URL.

Replaced and removed pictures, and pictures of deleted accounts, enter `storage_cleanup_jobs`. Keep `npm run storage:cleanup` scheduled.
