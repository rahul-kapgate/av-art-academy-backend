import { and, count, countDistinct, eq, max, min, sql } from "drizzle-orm";
import {
  courseResources, resources, courseMockBanks, mockQuestionBanks, mockQuestions,
  coursePyqPapers, pyqPapers, pyqQuestions,
  courseVideoSections, videoSections, videoLectures,
} from "../../../db/schema.js";
import { MOCK_TEST_CONFIG } from "../../mock-test/mock-test.config.js";

// Aggregate only published content assigned to this course. No question text,
// answer keys, file IDs, URLs or protected lesson data leave these queries.
export async function getModuleMetadata(client, courseId, slug) {
  switch (slug) {
    case "resources": {
      const [row] = await client.select({ resourceCount: count() })
        .from(courseResources)
        .innerJoin(resources, eq(resources.id, courseResources.resourceId))
        .where(and(eq(courseResources.courseId, courseId), eq(resources.status, "published")));
      return row;
    }
    case "mock-tests": {
      const [row] = await client.select({ questionCount: count(mockQuestions.id) })
        .from(courseMockBanks)
        .innerJoin(mockQuestionBanks, and(eq(mockQuestionBanks.id, courseMockBanks.bankId), eq(mockQuestionBanks.status, "active")))
        .innerJoin(mockQuestions, and(eq(mockQuestions.bankId, mockQuestionBanks.id), eq(mockQuestions.status, "published")))
        .where(eq(courseMockBanks.courseId, courseId));
      return { ...row, questionsPerTest: MOCK_TEST_CONFIG.questionsPerTest, durationMinutes: MOCK_TEST_CONFIG.durationMinutes };
    }
    case "pyq-tests": {
      const [row] = await client.select({
        paperCount: countDistinct(pyqPapers.id),
        questionCount: count(pyqQuestions.id),
        earliestYear: min(pyqPapers.year),
        latestYear: max(pyqPapers.year),
        minDurationMinutes: min(pyqPapers.durationMinutes),
        maxDurationMinutes: max(pyqPapers.durationMinutes),
      }).from(coursePyqPapers)
        .innerJoin(pyqPapers, and(eq(pyqPapers.id, coursePyqPapers.paperId), eq(pyqPapers.status, "published")))
        .innerJoin(pyqQuestions, eq(pyqQuestions.paperId, pyqPapers.id))
        .where(eq(coursePyqPapers.courseId, courseId));
      return row;
    }
    case "video-lessons": {
      const [row] = await client.select({
        sectionCount: countDistinct(videoSections.id),
        lectureCount: count(videoLectures.id),
        // A partial total would be misleading when imported durations are unknown.
        totalDurationSeconds: sql`case when count(${videoLectures.id}) > 0 and
          count(${videoLectures.id}) = count(${videoLectures.durationSeconds})
          then sum(${videoLectures.durationSeconds}) else null end`.mapWith(Number),
      }).from(courseVideoSections)
        .innerJoin(videoSections, and(eq(videoSections.id, courseVideoSections.sectionId), eq(videoSections.status, "published")))
        .innerJoin(videoLectures, and(eq(videoLectures.sectionId, videoSections.id), eq(videoLectures.status, "published")))
        .where(eq(courseVideoSections.courseId, courseId));
      return row;
    }
    // Keep live-test marketing metadata evergreen; schedules are protected student content.
    default:
      return null;
  }
}
