# Masterclass management — phases 1 and 2

Masterclasses have an independent `masterclasses` table. Existing courses are
unchanged. Migration 0021 adds a nullable `masterclass_id` to
`course_enrollments`, makes `course_id` nullable, and requires exactly one
target. Existing course uniqueness and foreign keys remain in place. A second
unique constraint prevents duplicate user/masterclass enrollments. Orders,
payments and installments continue to reference the enrollment ID indirectly;
no new payment tables are introduced.

## Phase boundary

This patch implements the schema and admin management only. Do not manually
insert masterclass enrollments or expose masterclasses through the existing
course checkout API. The existing course enrollment, checkout, payment,
coupon-redemption, student management, dashboard/reporting, and public/learning
queries still use course-specific targets. Phase 4 must extend these writers,
joins, filters, coupon scope/redemption, access snapshots and payment
reconciliation before accepting masterclass bookings. Phase 6 provides the
protected meeting/recording endpoints. Masterclass links are not returned from
any public API at this stage. RegistrationOpen is calculated schedule metadata,
not an available checkout endpoint.

## API (admin bearer token)

All URLs begin with `/api/v1/admin/masterclasses`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | / | Paginated list, page, limit, status, search |
| POST | / | Create a draft |
| GET | /:id | Full admin detail including private links and enrollment count |
| PATCH | /:id | Edit allowed fields |
| PUT | /:id/images/thumbnail | Raw WebP 1280×720 |
| PUT | /:id/images/banner | Raw WebP 1600×1000 |
| POST | /:id/publish | Publish complete draft with open registration |
| POST | /:id/cancel | Cancel an upcoming/live published session without enrollments |
| POST | /:id/archive | Archive draft, cancelled, or ended sessions without enrollments |

Create requires title, instructorName, language, isFree, priceAmount, startsAt,
endsAt. Registration closes at startsAt by default. Other fields may be supplied
during creation or patched later. Use timestamps with explicit numeric offsets
or Z; display in IST in the later admin UI. Prices are whole INR rupees,
matching courses. Response price amounts are decimal strings. Free = zero price
and null sale price; discounts must be positive and below regular price. Currency
is fixed INR. Access expiry is optional (null means no configured expiry), must
be later than the session end and must be snapshotted into each enrollment in
the next integration phase. Recording links may be edited after a session ends,
without changing its status. Admin list never contains meeting/recording URLs;
detail responses are admin-only and no-store.

Example create body (change dates as needed):
```json
{
  "title": "Still Life Drawing Masterclass",
  "shortDescription": "A live demonstration of still life drawing",
  "description": "Learn composition, proportions and graphite shading.",
  "instructorName": "Vickey Sir",
  "language": "Hindi & English",
  "highlights": ["Live demonstration", "Practical guidance"],
  "isFree": false,
  "priceAmount": 499,
  "salePriceAmount": 399,
  "startsAt": "2027-01-10T11:00:00+05:30",
  "endsAt": "2027-01-10T13:00:00+05:30",
  "meetingProvider": "google_meet",
  "meetingUrl": "https://meet.google.com/example"
}
```

Upload both image files separately with Content-Type: image/webp (binary body),
maximum 1,000,000 bytes. ImageKit folder: /masterclasses/thumbnails/:id or
/masterclasses/banners/:id. Previous images are intentionally retained, as
production and local databases may reference the same ImageKit objects.
Publish validates descriptions, images, meeting details and registration cutoff.
There is no hard-delete action. Archived/cancelled records cannot be edited or
republished; create a new masterclass instead. Cancellation/archival of a
masterclass with enrollment history is intentionally blocked until fulfillment,
refunds and access-preservation policies are integrated. Changing a schedule
or access expiry with existing enrollments is also blocked.

## Local installation and verification

```powershell
npm run db:check
npm run db:migrate
node --test scripts/test-masterclass.mjs
node --test scripts/test-enrollment-pricing.mjs
npm run dev
```

Use the local development database first. Swagger UI under /docs has the
Admin Masterclasses tag. No environment variables or dependencies are added.
Future phase: meeting URL returned immediately after authorized active
enrollment, not 15 minutes before start; ensure cancellation, revoked/expired
access, and leaked public payloads are all blocked server-side.
