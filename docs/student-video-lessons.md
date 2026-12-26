# Student video lessons — Phase 6.1

Apply migration 0014 before running the new backend. This adds only `video_lecture_progress`; imported video sections and lectures are unchanged.

## Learning progress
- Only assigned published sections and published lectures are visible to a user with an active enrollment and the enabled Video Lessons module. Empty sections are omitted.
- Progress is per user/course/lecture. A shared lecture in two courses has separate progress in each course. Re-enrollment in the same course retains progress.
- A playback position is the student's last saved position, not the maximum watched time. Rewinding is supported. A configured lecture duration takes precedence over optional duration observed by the player.
- Completion is a personal marker. Send completed:true when the player ends or the student chooses Mark complete. Explicit completed:false clears completion. Position-only updates preserve completion.
- Media version is derived from provider and media ID. A different video resets visible progress and old version writes fail with 409. Reverting to the identical media may restore its old progress if not overwritten.
- Unlike assessment history, personal playback records are deleted if the student, course or lecture is deleted (cascade).
- YouTube embeds are not DRM: authorized users can still discover the underlying video ID. Unlisted videos can be shared outside the academy. Do not rely on unlisted URLs to enforce confidentiality.

## Swagger verification
Sign in as an enrolled user. Base: `/api/v1/me/courses/{courseId}/video-lessons`.

1. GET base — sections with lectures, progress and summary.lastLectureId.
2. GET `/lectures/{lectureId}` — provider, video ID, embed URL, mediaVersion and saved state.
3. PATCH `/lectures/{lectureId}/progress` — e.g.
   `{"mediaVersion":"<token from step 2>","positionSeconds":120,"observedDurationSeconds":1800}`
4. Open lecture again and verify positionSeconds is 120.
5. PATCH progress with `{"mediaVersion":"<token>","completed":true}`; confirm completion count in listing. Send completed:false to undo.
6. GET `/lectures/{lectureId}/thumbnail` if hasThumbnail is true.
7. Verify unpublished/unassigned lectures and access to unenrolled courses are denied.
