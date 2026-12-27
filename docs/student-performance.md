# Phase 10.6 — Student performance dashboard

Requires Phase 10.5. No new migration, npm package or environment variable. Read-only and limited to the signed-in student.

- `GET /api/v1/me/performance?courseId=&type=all|mock|pyq|live` — summary, totals by test type, last 20 results and difficulty breakdown.
- `GET /api/v1/me/performance/tests?courseId=&type=&page=1&limit=10` — finished tests.

Definitions match the admin reports: score percentage is score / total marks; the average weighs each finished attempt equally; accuracy is correct / answered. Difficulty rate is correct / all questions, including unanswered. Submitted and time-expired attempts count; attempts in progress do not. `byType` follows the course filter but not the type filter.

Live scores are excluded until the shared test ends. `liveResultsPending` counts submitted live tests that are still locked. Cancelled live tests are excluded. The admin student view additionally waits until every participant is finalized, so it can show a live result slightly later.

Results stay visible after course access ends, but questions and answers still need active access.
