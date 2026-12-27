# Phase 7.5: Live test results and analytics

Requires Phases 7.1 and 7.2, including migration 0016. No new migrations or packages.

- Admin: GET /api/v1/admin/live-tests/:testId/analytics — participation (attempts started, not total course enrollment), submitted/expired counts, average/highest/lowest score, question-level correct/incorrect/unanswered counts.
- Admin: GET /api/v1/admin/live-tests/:testId/results?page=1&limit=20 — paginated results with name, email, original course, score, time and rank.
- Admin: GET /api/v1/admin/live-tests/:testId/results/:attemptId — individual answer review.
- Student: GET /api/v1/me/courses/:courseId/live-tests/:testId/leaderboard?page=1&limit=20 — anonymous leaderboard and own score/rank. Active course/module access and an own completed attempt required.

Results are only available for published tests after the scheduled deadline. If the existing expiry worker has not finalized every attempt, endpoints return 409 rather than publishing partial rankings. Refresh shortly. Ranks use SQL competition ranking (1, 1, 3), score only, across all courses assigned to the same test. Rank can change if a participant deletes their account. Deleted accounts are excluded from ranking, but retained anonymously in admin totals and question analysis. No email, name or user ID is exposed to students. All pages use a stable ID ordering for tied scores, and repeatable-read transactions for internally consistent results.

Manual test: publish a three-question test for two courses, take it using two or more enrolled student accounts, submit one early, leave another to expire. Confirm analytics and leaderboard are locked before end; afterwards compare individual scores, question counts, equal-score ranks and own row. Try with a non-participant, revoked enrollment and unassigned course; verify errors. Use the local test database.
