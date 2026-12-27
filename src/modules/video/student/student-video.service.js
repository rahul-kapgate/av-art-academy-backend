import {createHash} from "node:crypto";
import {db} from "../../../config/database.js";
import AppError from "../../../utils/AppError.js";
import {getSignedUrl} from "../../../services/storage/storage.service.js";
import {previewUrl} from "../video.provider.js";
import {lockLearningEntitlement} from "../../learning/learning.repository.js";
import * as repo from "./student-video.repository.js";

const missing=()=>new AppError("Published video lecture not found in this course.",404);
const denied=()=>new AppError("Active enrollment and the Video Lessons module are required.",403);

// The token identifies the actual provider/media pair, not an editable title.
export const mediaVersion=row=>createHash("sha256").update(JSON.stringify([row.videoProvider,row.videoId])).digest("hex");

function currentProgress(row) {
  const stored=row.progress?.mediaVersion===mediaVersion(row)?row.progress:null;
  const observedDurationSeconds=stored?.observedDurationSeconds??null;
  const duration=row.durationSeconds??observedDurationSeconds;
  return {positionSeconds:Math.min(stored?.positionSeconds??0,duration??2147483647),
    observedDurationSeconds,completedAt:stored?.completedAt??null,updatedAt:stored?.updatedAt??null};
}
function lectureSummary(row) {
  return {id:row.id,title:row.title,description:row.description,displayOrder:row.displayOrder,
    durationSeconds:row.durationSeconds,hasThumbnail:Boolean(row.objectKey),progress:currentProgress(row)};
}
function detail(row) {
  return {...lectureSummary(row),sectionId:row.sectionId,videoProvider:row.videoProvider,
    videoId:row.videoId,embedUrl:previewUrl(row.videoProvider,row.videoId),mediaVersion:mediaVersion(row)};
}

export function createStudentVideoService(database=db,{clock=()=>new Date(),sign=getSignedUrl}={}) {
  async function authorize(tx,userId,courseId) {
    const access=await lockLearningEntitlement(tx,userId,courseId,clock,"video-lessons");
    if(!access)throw denied();
    checkExpiry(access);
    return access;
  }
  function checkExpiry(access) {
    if(access.expiresAt&&access.expiresAt<=clock())throw denied();
  }
  async function lecture(tx,userId,courseId,id) {
    const [row]=await repo.availableLectures(tx,courseId,userId,id);
    if(!row)throw missing();
    return row;
  }
  return {
    list:(userId,courseId)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const rows=await repo.availableLectures(tx,courseId,userId);
      checkExpiry(access);
      const sections=new Map();
      let completedLectures=0,lastLectureId=null,lastUpdated=null;
      for(const row of rows) {
        if(!sections.has(row.sectionId))sections.set(row.sectionId,{id:row.sectionId,title:row.sectionTitle,
          description:row.sectionDescription,displayOrder:row.sectionOrder,lectures:[]});
        const item=lectureSummary(row);
        sections.get(row.sectionId).lectures.push(item);
        if(item.progress.completedAt)completedLectures++;
        if(item.progress.updatedAt&&(!lastUpdated||item.progress.updatedAt>lastUpdated)){
          lastUpdated=item.progress.updatedAt;lastLectureId=item.id;
        }
      }
      return {sections:[...sections.values()],summary:{totalLectures:rows.length,completedLectures,lastLectureId}};
    }),
    get:(userId,courseId,id)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const row=await lecture(tx,userId,courseId,id);checkExpiry(access);
      return {lecture:detail(row)};
    }),
    save:(userId,courseId,id,input)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const row=await lecture(tx,userId,courseId,id);
      const version=mediaVersion(row);
      if(input.mediaVersion!==version)throw new AppError("This video has changed. Reload the lecture before saving progress.",409);
      const old=currentProgress(row);
      const observedDurationSeconds=input.observedDurationSeconds??old.observedDurationSeconds;
      const duration=row.durationSeconds??observedDurationSeconds;
      const positionSeconds=Math.min(input.positionSeconds??old.positionSeconds,duration??2147483647);
      checkExpiry(access);
      const now=clock();
      const saved=await repo.saveProgress(tx,{userId,courseId,lectureId:id,mediaVersion:version,
        positionSeconds,observedDurationSeconds,
        completedAt:input.completed===true?(old.completedAt??now):input.completed===false?null:old.completedAt,
        updatedAt:now});
      // Completion is a personal learning marker, not evidence of verified viewing.
      return {lectureId:id,progress:currentProgress({...row,progress:saved})};
    }),
    thumbnail:async(userId,courseId,id)=>{
      const object=await database.transaction(async tx=>{
        const access=await authorize(tx,userId,courseId);
        const row=await lecture(tx,userId,courseId,id);checkExpiry(access);
        if(!row.objectKey)throw new AppError("Lecture has no custom thumbnail.",404);
        return {storageProvider:row.storageProvider,storageBucket:row.storageBucket,objectKey:row.objectKey};
      });
      return {url:await sign(object),expiresIn:300};
    },
  };
}
export const studentVideoService=createStudentVideoService();
