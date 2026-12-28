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

## Shared resources and S3-compatible storage

Create a **private** bucket in DBByte first (not a public/CDN bucket); generate
a bucket-scoped read/write/delete API key if available. Configure the backend
only, locally and on the deployment service:

```env
STORAGE_PROVIDER=dbbyte
STORAGE_ENDPOINT=https://s3.dbbyte.com
STORAGE_REGION=auto
STORAGE_ACCESS_KEY_ID=
STORAGE_SECRET_ACCESS_KEY=
STORAGE_BUCKET=av-art-academy-resources
STORAGE_FORCE_PATH_STYLE=true
```

Do not commit the actual keys. The bucket name must match the dashboard.
Run `npm install` to install AWS SDK dependencies and regenerate the lockfile
before using `npm ci` in deployment. Apply `npm run db:migrate`. Run
`npm run storage:smoke` to upload, inspect, download and delete a unique test
object; the command never prints a signed URL or secret. Verify independently
that anonymous access to the private bucket is denied.

Create a draft with POST /api/v1/admin/resources (PDF, image or HTTPS link).
For PDF/image drafts upload with PUT /api/v1/admin/resources/:id/file?fileName=notes.pdf:
send the binary file body, not multipart JSON, with its MIME Content-Type.
PDF documents use DBByte (or the active S3-compatible provider). JPEG, PNG and WebP images use private ImageKit uploads, with basic signature checks and a 10 MiB
limit. Publish or archive with PATCH /api/v1/admin/resources/:id. Resource
type is immutable. Admin preview URL: GET /api/v1/admin/resources/:id/access.

Assign one or more resourceIds using POST /api/v1/admin/courses/:id/resources.
List with GET, update per-course displayOrder/isFree or remove an assignment
with PATCH/DELETE /api/v1/admin/courses/:id/resources/:resourceId.
Assignments can be managed even when a module is disabled; student access
requires a published public course, enabled Resources module and published
resource. Only free previews are accessible until enrollment is implemented.
An external HTTPS link cannot be made private by this app. Signed file URLs
are bearer URLs valid for 5 minutes and can be shared until expiration.

File replacement and deletion enqueue old files in storage_cleanup_jobs.
Run `npm run storage:cleanup` periodically as a private job (e.g. hourly);
it processes up to 100 eligible jobs per run, retrying provider errors.
Failed uploads become eligible after an hour. Assignment removal does not
delete the shared resource, and global deletion is blocked while assigned.
Keep backups independently: the free DBByte tier lacks versioning.

The active provider is configured through STORAGE_* variables. To continue
reading or cleaning old objects during a provider migration, configure
STORAGE_<PROVIDER>_ENDPOINT, _REGION, _ACCESS_KEY_ID, _SECRET_ACCESS_KEY,
_BUCKET and _FORCE_PATH_STYLE for each previous provider (uppercase slug,
hyphens replaced with underscores). Copy objects and update their recorded
locations only after verifying the copies. Provider switching does not
automatically migrate files. ImageKit course imagery remains unchanged.

## Admin Question Bank (mock-test phase 1)

Run `npm run db:migrate` before deploying. No new dependencies or storage
credentials are needed. Private JPEG/PNG/WebP question images (maximum 5 MiB)
use the existing IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT. Existing
DBByte images still use their recorded provider. The same storage:cleanup job
handles both providers.

Create shared banks via /api/v1/admin/mock-test/banks. Create questions at
/admin/mock-test/banks/:bankId/questions with questionText, difficulty,
options (2–8 unique numeric IDs with nonempty text), correctOptionId,
optional explanation and status (defaults to draft). Duplicate question
text within a bank is rejected using a normalized SHA-256 hash and unique
constraint. Bank names are case-insensitive unique. Only admins can see
questions and correct answers. GET supports pagination, search, difficulty,
status and image filters. Bank difficulty counts count published questions.

Upload an image using PUT /api/v1/admin/mock-test/banks/:bankId/questions/:questionId/image?fileName=question.png
with the raw file body and correct Content-Type. Use GET .../image/access
for a signed preview URL, DELETE .../image to remove it. Replaced/deleted
images enter the existing cleanup queue; run the private cleanup job
periodically as before.

PUT /api/v1/admin/courses/:id/mock-bank with {"bankId":"<uuid>"} assigns
one active bank to a course, replacing any previous link. A bank can be
shared across courses. DELETE removes only the assignment. Manage
course_modules independently; no student-facing test access is introduced.

Bank deletion requires an empty, unassigned bank. Archived banks cannot
receive new questions or assignments until reactivated. Existing assignments
remain. This phase does not import V2 data or create attempts, scoring,
timer, or result APIs. Future attempt snapshots must retain referenced
historical image objects before enabling historical-image cleanup.

### ImageKit routing for resources and questions

Apply migration 0007 before deploying the updated backend. No admin UI changes
are required; API payloads and five-minute signed access URLs are unchanged.
New resource images use /resources/images/<resource-id>/<uuid>.<ext> and
new question images use /mock-tests/questions/<question-id>/<uuid>.<ext>.
PostgreSQL records the provider, path, ImageKit file ID and unsigned base URL;
the unsigned URL is never returned by the resource/question APIs. Uploads are
private and previews use signed URLs generated server-side. Do not enable
public named transformations for restricted files. Keep existing ImageKit
credentials for this media library and existing DBByte credentials while
legacy files/cleanup jobs remain. Do not manually rename managed ImageKit files.
The cleanup queue can recover uploads by exact path, even if the DB commit fails.
No existing files are copied or deleted by the migration itself.

### One-time MAH AAC CET question import

The bundled data file is the user's V2 export (599 questions, 53 with images),
targeting existing active bank b15cba36-a1eb-4bc8-80d3-01af2c92d298.
Verify the target DATABASE_URL and back up the new database before running.
Migration 0007_imagekit_media_storage must already be applied.

```sh
node scripts/import-mock-questions.mjs --dry-run
node scripts/import-mock-questions.mjs --check
node scripts/import-mock-questions.mjs --apply
```

Dry-run validates the complete export offline. Check verifies the target bank
and prints conflicts without changing anything. Apply imports text-only
questions as published and image questions as draft until ImageKit signed
delivery is verified. Leave the question bank unedited while importing and
run only one import process at a time. Failed rows are reported by legacy ID
and can be retried with the same command. No old Supabase data is modified.
Existing questions with different IDs/content, archived status, or manually
changed images are not overwritten. Keep old files until you verify results.

If old public Supabase URLs no longer work, export the images with their
original basenames into a local folder (no subfolders), then use:

```sh
node scripts/import-mock-questions.mjs --apply --images-dir=./old-images
```

Files must be valid JPEG/PNG/WebP images at most 5 MiB. The script uses the
existing ImageKit upload service and cleanup queue. The source JSON is only
for migration, not served publicly. The script does not assign a bank to a
course or create attempts/results.

## PYQ Paper Management (admin phase)

Run `npm run db:migrate` to apply 0008_pyq_papers. Admin-only APIs are
documented under PYQ Management. Create each paper with title, year, optional
examDay, totalQuestions (1–500), and durationMinutes (1–600). Questions have
2–8 options, a correct option, difficulty, positive integer marks, optional
explanation and optional private ImageKit image (JPEG/PNG/WebP up to 5 MiB).

Questions append in creation order; PATCH question/order with direction up/down
swaps adjacent questions. Published or archived papers must return to draft
before editing questions or configuration. Publication requires an exact
question count. Papers are reusable across courses via course_pyq_papers,
with per-course displayOrder; module availability is managed separately.
A paper may be assigned as draft but archived papers cannot be newly assigned.
Deletion requires an empty unassigned paper. Image replacements/deletions use
the existing durable storage cleanup queue. Existing ImageKit configuration is
reused, and question images are stored under /pyq/questions/<id>/<uuid>.<ext>.

No student-facing test, attempts, scoring or old PYQ data import is included.

### One-time V2 PYQ import

After applying migration 0008, back up the destination database and ensure
DATABASE_URL points at the new database and ImageKit is configured. The old
exports contain 21 papers, 839 questions, and 126 image URLs. They do not
contain durations: the import defaults to 60 minutes per paper, configurable
with --duration-minutes=N (same value on retries). Titles are generated from
exam year/day. Original question order is ascending old question ID.

```sh
node scripts/import-pyq-papers.mjs --dry-run
node scripts/import-pyq-papers.mjs --check
node scripts/import-pyq-papers.mjs --apply
```

Only --apply changes anything. Each paper is created as a draft with stable
UUIDs and original question text, options, answers, marks, difficulty and
timestamps. An entire paper is published only after the original question
count and every required signed ImageKit image are verified. Repeat --apply
with the same duration to resume draft papers without duplicating completed
papers/images. Manually changed or conflicting paper/question data is not
overwritten. Run one import process at a time; do not edit papers during
migration. No old database or storage changes are performed.

If old public image URLs are unavailable, download the files preserving the
old paper-ID subfolders and original basenames (old-images/<paper-id>/<name>),
then use --apply --images-dir=./old-images. The importer detects actual JPEG,
PNG or WebP content even if the extension is incorrect (5 MiB per file).

The script does not assign papers to courses because the old course ID is
not a new UUID. Assign the imported papers through Course Management after
verification. No attempt history or student APIs are imported.

## Video management

Apply `npm run db:migrate` to create `video_sections`, `video_lectures` and
`course_video_sections`. A section can be assigned to more than one course.
The Video module must be enabled separately in the course module settings.

Upload videos to YouTube and choose Unlisted (allow embedding). In the admin,
create a section, add lectures using a YouTube link or ID, optionally set the
duration in seconds and free-preview flag, then mark lectures published and
publish the section. Assign the section to courses and set the order.
Move sections to draft before editing. Only empty unassigned sections can be
deleted; deleting a lecture does not delete the original YouTube upload.
Custom thumbnails are optional private ImageKit files, using the existing
ImageKit setup and storage cleanup job. No YouTube API key is needed. YouTube
availability and embed permission are not verified by the API.

`video_provider` and `video_id` separate the provider from its identifier;
`src/modules/video/video.provider.js` contains the provider adapter.
Only YouTube is implemented initially; adding another provider requires adapter,
validation and admin UI changes, but the basic lecture schema remains reusable.
Unlisted videos are not access-controlled: anyone with the link can view them.
Student enrollment checks, playback APIs and watch progress are future work.

## Emails

All emails go through `src/services/email/email.client.js` (Resend, with a timeout,
retries and error logging). Payment, refund, course access and deletion-cancelled
emails are sent in the background after the database commit, so a failed email never
blocks the action. Every template uses `templates/layout.js`. Test with
`node --test scripts/test-emails.mjs`; no real email is sent.

Optional environment variables:

```env
SITE_URL=https://www.avartacademy.in
REGISTRATION_OTP_MAX_PER_HOUR=5
TRUST_PROXY_HOPS=2
```

`TRUST_PROXY_HOPS` is the number of proxies that add to `X-Forwarded-For`:
Vercel, then the server's own proxy. The server's proxy must append the header
(Nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`).
To check it, submit a wrong login on the website from two different networks:
both responses should start with `RateLimit-Remaining: 9`.
