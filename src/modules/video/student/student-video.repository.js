import {and,asc,eq} from "drizzle-orm";
import {courseVideoSections as links,videoSections as sections,videoLectures as lectures,videoLectureProgress as progress} from "../../../db/schema.js";

// Called only inside a transaction with the student/course entitlement locked.
export function availableLectures(tx,courseId,userId,lectureId) {
  const query=tx.select({
    sectionId:sections.id,sectionTitle:sections.title,sectionDescription:sections.description,sectionOrder:links.displayOrder,
    id:lectures.id,title:lectures.title,description:lectures.description,displayOrder:lectures.displayOrder,
    videoProvider:lectures.videoProvider,videoId:lectures.videoId,durationSeconds:lectures.durationSeconds,
    storageProvider:lectures.storageProvider,storageBucket:lectures.storageBucket,objectKey:lectures.objectKey,
    progress:{mediaVersion:progress.mediaVersion,positionSeconds:progress.positionSeconds,
      observedDurationSeconds:progress.observedDurationSeconds,completedAt:progress.completedAt,updatedAt:progress.updatedAt},
  }).from(links).innerJoin(sections,eq(links.sectionId,sections.id))
    .innerJoin(lectures,eq(lectures.sectionId,sections.id))
    .leftJoin(progress,and(eq(progress.userId,userId),eq(progress.courseId,courseId),eq(progress.lectureId,lectures.id)))
    .where(and(eq(links.courseId,courseId),eq(sections.status,"published"),eq(lectures.status,"published"),
      lectureId?eq(lectures.id,lectureId):undefined))
    .orderBy(asc(links.displayOrder),asc(sections.id),asc(lectures.displayOrder),asc(lectures.id));
  // Admin edits lock the section first. Locking the section and lecture here
  // prevents provider replacement or unpublishing during a progress write.
  return query.for("share",{of:[links,sections,lectures]});
}

export async function saveProgress(tx,input) {
  const {userId,courseId,lectureId,...values}=input;
  const [row]=await tx.insert(progress).values(input).onConflictDoUpdate({
    target:[progress.userId,progress.courseId,progress.lectureId],set:values,
  }).returning();
  return row;
}
