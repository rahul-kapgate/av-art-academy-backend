# Phase 8.1 — Admin Mock Test Results

No new tables or packages. Requires existing mock test attempts migration (0012) and student attempt API.

Base: `/api/v1/admin/mock-test/results` (admin bearer required).
- GET / — paginated attempts
- GET /analytics — totals and difficulty analysis
- GET /questions — paginated historical question-version statistics
- GET /:attemptId — finalized attempt and original answer review
- GET /:attemptId/questions/:questionId/image — signed historical image URL (300 seconds)

List, analytics and questions accept `search` (literal name/email substring), `courseId`, `bankId`, `status`, `from`, `to`, `page`, `limit`. Date filters apply to start time inclusive in IST. Summary includes all matching attempts; score and answer stats only use submitted/expired attempts. The existing deadline worker finalizes overdue attempts; reports do not mutate results. Refresh if an overdue attempt remains in progress.

Unique students counts distinct surviving user IDs, not anonymous attempts. Deleted accounts are retained in totals without identity. Bank/course names reflect current metadata; deleted bank name is null. Accuracy is correct / answered (null if none answered); question correct rate is correct / appearances, including unanswered. Average score percentage is average of each finalized attempt's percentage. Same source question with a different text/options/key/difficulty/image is grouped separately, and identical deleted-source snapshots within the same bank are grouped. No leaderboard or CSV in this phase.

To test locally: take two mock tests in the same course; submit one with correct and incorrect answers, leave one in progress. Verify counts and score exclusion, question appearances and difficulty, filters by name/course/bank/date/status, page navigation, attempt review, image viewing and admin-only route guards. Use local test database, not production.
