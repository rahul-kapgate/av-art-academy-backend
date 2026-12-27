# Phase 8.3 — Admin PYQ Test Results

Requires existing PYQ attempt migration 0013 and Phase 8.1 reporting. No new tables or dependencies.

Admin-only GET endpoints below /api/v1/admin/pyq/results:
- / — paginated attempts
- /analytics — summary and difficulty breakdown
- /questions — question appearance analytics (paginated)
- /:attemptId — finalized attempt review
- /:attemptId/questions/:questionId/image — signed historical question image

Filters: search (student name/email), courseId, paperId, year, examDay (1–31 or "none"), status, from/to (inclusive IST start dates), page/limit. Selection by paper ID applies to existing papers; historical year/day filters also work when the paper was deleted. No bankId filter on PYQ.

Score percentage = score / original total_marks × 100; average percentage averages each finalized attempt's percentage equally. Highest/lowest percentage compare normalized scores across papers. Accuracy is correct / answered; question correct rate is correct / appearances (including unanswered). Edited paper/question versions stay distinct in question stats; the report uses original title, year, day, question text, options, marks and position. Deleted accounts remain anonymous in historical counts. No new score writes; the existing expiry worker finishes overdue attempts. No leaderboard or export yet.

Test using local PostgreSQL: submit one weighted 20-question paper and one 50-question paper; check original totals and percentage comparisons, filters (including two examination days), individual answer marks, signed images, anonymous history and in-progress exclusion. The existing mock module uses the shared service with original mock scoring unchanged.
