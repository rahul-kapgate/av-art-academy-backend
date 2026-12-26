# Student mock tests — Phase 4.1

Apply migration `0012_mock_test_attempts` to the intended database before running the backend or storage cleanup. No frontend/admin changes, new npm dependencies or environment variables.

## Format and eligibility
- One active question bank per course (the existing assignment model), with 12 easy, 20 medium, 8 hard published questions. 40 total, 60 minutes, no duplicates in an attempt. Insufficient difficulty quotas block new attempts.
- Every correct answer earns one mark; no negative marking.
- The authenticated student must have active enrollment, a published course and the enabled Mock Tests module. All reads, saves, result and image requests check access and ownership. A previously started test can resume its snapshots if the bank is archived/reassigned, while eligibility remains valid.
- Questions, option IDs, correct answers, explanations and image locations are snapshotted at start. Old question images referenced by snapshots are retained by storage cleanup. Answer keys never appear in active attempt payloads or errors. Signed images are valid for five minutes.
- Accounts deleted through the existing flow leave attempts with `user_id = NULL`, preserving anonymous results. Source question deletion sets the source reference to NULL. History is retained even when access is revoked, but student APIs require active access.

## Swagger test sequence
Login as an enrolled user in `/docs`. The admin role cannot use student endpoints. Use the assigned course UUID in every request.

Base: `/api/v1/me/courses/{courseId}/mock-tests`

1. GET base: check `ready`, `reason`, `config`, and `activeAttempt`.
2. POST `/attempts`: empty request, returns HTTP 201 and `data.attempt.id` plus 40 `data.questions`. A second POST while active returns HTTP 200 and the same attempt. Save its ID and an attempt-question ID from the response.
3. GET `/attempts/{attemptId}`: resume with server deadline and saved answers.
4. PATCH `/attempts/{attemptId}/questions/{questionId}`: use the attempt-question ID, and an option ID from its options. Example body:
   `{"selectedOptionId":1,"markedForReview":true}`
   Send `{"selectedOptionId":null}` to clear; `{"markedForReview":false}` to change review state independently. The UI should serialize saves and wait for the final save before submit.
5. GET `/attempts/{attemptId}/questions/{questionId}/image` for questions with `hasImage=true`. Refresh expired URLs.
6. GET `/attempts/{attemptId}/result` while active returns 409.
7. POST `/attempts/{attemptId}/submit`: empty request, returns immutable scoring summary. Repeated submissions return the same summary.
8. GET `/attempts/{attemptId}/result`: returns scoring, correct option IDs and explanations.
9. GET `/attempts?page=1&limit=20`: lists this student's attempts only.

Expiry is decided on the server. Answer writes at/after `deadlineAt` return 409 and the attempt is finalized using previously saved answers. The background worker scans every minute while the server is awake; once it restarts or an attempt is read/resumed/submitted, overdue attempts are also finalized. The stored completion time for an expired attempt is its deadline, not the later processing time. A student whose enrollment expires mid-test cannot keep accessing the test. Attempts remain in history.
