# Live Test Management — Phase 7.1

This phase implements **admin backend only**. Apply the patch after the Phase 6.1 video progress migration, then run `npm run db:migrate`, `npm run db:check` and `npm run dev`. Use the local development database. No new packages or environment variables.

## How it works

- Create a draft, choose an active mock question bank, assign one or more courses, set the future start time and difficulty distribution.
- The default test has 40 questions (12 easy, 20 medium, 8 hard), duration 60 minutes. Per-test counts may total 1–100; duration 1–600 minutes. The end time is calculated by the backend from the start and duration.
- Date inputs require an ISO 8601 timezone offset (e.g. `+05:30`). PostgreSQL stores timezone-aware instants; the future admin UI can display Asia/Kolkata time.
- Publishing requires at least one assigned published course with the Live Tests module enabled and enough published bank questions in every requested difficulty. The bank does not have to be independently assigned as the course's Mock Tests bank.
- The backend randomly selects exactly the configured counts and stores one shuffled immutable paper with question text/options/answer/explanation and image references. Publish is transactional and idempotent. The shared test uses the same paper across every assigned course. Editing/deleting bank questions or replacing images does not invalidate the frozen paper; storage cleanup retains referenced images.
- The schedule and course assignments cannot change after publication. Only the optional later analysis class time/HTTPS meeting URL can be updated. A published test may be cancelled before it starts; drafts can be deleted. Cancelled and ended records are retained.
- Status is stored as draft/published/cancelled. State is calculated using server time as upcoming/live/ended for published tests. No cron needed just to determine the state.
- Admin detail includes answer keys and meeting URL; no student endpoints are added in this phase. Never expose the admin payload to students.

## Admin endpoints

All require the authenticated admin role. Prefix: `/api/v1/admin/live-tests`.

| Method | Path | Purpose |
|---|---|---|
| GET | / | Paginated list, optional status filter |
| POST | / | Create draft |
| GET | /:testId | Detail, course assignments, bank difficulty counts and frozen questions |
| PATCH | /:testId | Edit draft or update published analysis details |
| POST | /:testId/publish | Validate, select and freeze questions |
| POST | /:testId/cancel | Cancel before start |
| DELETE | /:testId | Delete draft |
| GET | /:testId/questions/:questionId/image | Admin signed ImageKit image |

Example create request (replace IDs and choose a future date):

```json
{
  "title": "MAH AAC CET Live Test 1",
  "bankId": "b15cba36-a1eb-4bc8-80d3-01af2c92d298",
  "courseIds": ["c24d0874-67bf-4113-95ad-3a34fb60fb7b"],
  "startsAt": "2027-01-10T10:00:00+05:30",
  "durationMinutes": 60,
  "difficulty": {"easy": 12, "medium": 20, "hard": 8},
  "analysisAt": "2027-01-10T12:00:00+05:30"
}
```

For Phase 7.2 student APIs: validate active enrollment and module; allow one submission per student per shared live test (even if enrolled in two assigned courses); enforce a common server deadline; never disclose questions before the start or correct answers before the test ends; persist answers/results, then expose the protected analysis class link. This phase does not implement those endpoints or either frontend yet.
