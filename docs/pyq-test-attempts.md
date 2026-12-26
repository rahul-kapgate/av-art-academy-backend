# Student PYQ Tests (Phase 5.1)

Run `npm run db:migrate` before starting the updated backend. Migration 0013 adds two protected tables, without replacing imported papers or mock tests. No additional packages or environment variables.

- Students only see published papers assigned to their enrolled course through the enabled PYQ Tests module.
- Every paper supplies its own question count, duration, order and marks. Correct answers earn configured marks; incorrect and unanswered questions earn zero.
- One active PYQ attempt per student/course, independent of mock tests. A student can repeat a paper after finishing. Starting the same active paper resumes it; starting another while active returns 409.
- Snapshots retain paper title/year/day, question order, options, marks, answers and image location. Source edits, unassignment or archival do not change existing attempts. Access still requires an active enrollment and enabled module. User deletion sets user_id to NULL, preserving history.
- The server owns timing and scoring. Answers/explanations are not returned until finalization. Signed question images expire after five minutes. Old images referenced by attempts are retained by cleanup.

## Swagger test flow
Login as an enrolled student, not an admin. Base: `/api/v1/me/courses/{courseId}/pyq-tests`.

1. GET base: list assigned published papers and active attempt (if one exists).
2. POST `/attempts` with `{"paperId":"<paper UUID>"}`. Save the returned attempt ID and attempt-question IDs. Repeat the same POST to resume.
3. GET `/attempts/{attemptId}` to load the saved answers and deadline.
4. PATCH `/attempts/{attemptId}/questions/{questionId}` with `{"selectedOptionId":1,"markedForReview":true}`. The option ID must be present in the snapshot options. Use null to clear.
5. GET `/attempts/{attemptId}/questions/{questionId}/image` if hasImage is true.
6. POST `/attempts/{attemptId}/submit` (no request body). Check score out of totalMarks and correct/incorrect/unanswered counts.
7. GET `/attempts/{attemptId}/result` for correct answers, explanations and per-question marks.
8. GET `/attempts?page=1&limit=20` for history.

Check a 20-question and a 50-question paper. Also test returning to an in-progress attempt, an expired attempt and a paper not assigned to the student's course.
