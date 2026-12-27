# Phase 7.2 — Student Live Tests API

Prerequisite: Phase 7.1 admin live test scheduling and published frozen papers. Apply this patch to the backend and run `npm run db:migrate`, `npm run db:check`, and `npm run dev`. No new packages or env variables.

## Rules

- Only active students enrolled in an assigned published course with Live Tests enabled can use these APIs.
- Every student uses the same immutable paper. No paper or signed image is available through the live test API until an attempt exists and the scheduled start has arrived.
- All students share the scheduled deadline. A student joining at 10:20 for a 10:00–11:00 test gets 40 minutes, not 60. Server time is authoritative.
- One attempt per student per **live test**, even if the same test belongs to multiple courses. Repeat start/resume does not generate another attempt. The stored course ID is the course through which the student originally started; any currently eligible assigned course can access the attempt.
- Answers and review flags persist independently from the shared paper. Use PATCH with either field; send `selectedOptionId: null` to clear a saved answer.
- Submit closes the attempt. After the deadline the backend automatically finalizes saved answers via request-time processing and a bounded periodic worker.
- Scoring: 1 per correct answer, no negative marking. Even a student who submits early receives no scores/correct answers/explanations until the shared deadline. The test bank itself can be reused in practice tests; this is not an anti-cheating or proctoring system.
- The optional analysis meeting URL is not returned in listing or test detail. The separate protected analysis endpoint unlocks at the scheduled class time, whether or not the eligible student participated. No video hosting or meeting provider integration is required.
- After account deletion the attempt's user reference becomes NULL; the historical score and answers remain, but cannot be accessed by another student.
- Migration creates `live_test_attempts`, `live_test_answers` and composite foreign keys to prevent connecting an answer to a question in another test. Direct anonymous/authenticated Supabase access is revoked; the backend owns access control.

## Endpoints

Base path: `/api/v1/me/courses/:courseId/live-tests`.

| Method | Path | Purpose |
|---|---|---|
| GET | / | Paged schedules and own attempt (if any) |
| GET | /:testId | Schedule and own attempt |
| POST | /:testId/attempt | Start or resume |
| GET | /:testId/attempt | Resume existing paper / saved answers |
| PATCH | /:testId/attempt/questions/:questionId | Select / clear answer or mark review |
| POST | /:testId/attempt/submit | Submit or finalize expired attempt |
| GET | /:testId/attempt/result | Full result after test ends |
| GET | /:testId/attempt/questions/:questionId/image | Signed ImageKit URL |
| GET | /:testId/analysis | Protected meeting join URL |

All require student bearer authentication. Successful responses use the existing `{success:true,data:...}` envelope. The list returns test state (upcoming/live/ended/cancelled), schedules, serverNow, and the student's attempt status and counts when released. The attempt response supplies questions, `deadlineAt`, `remainingSeconds`, `serverNow`, and `resultAvailable`. A student who has not participated cannot request a result or start after the deadline.

Angular admin UI (7.3), Next.js student UI (7.4), teacher analytics and leaderboard (7.5) follow separately.
