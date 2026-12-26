import {db} from "../../config/database.js";
import AppError from "../../utils/AppError.js";
import * as storage from "../../services/storage/storage.service.js";
import {objectLocation,queueCleanup,removeCleanup} from "../resources/resource.repository.js";
import {normalizeVideo,previewUrl} from "./video.provider.js";
import * as repo from "./video.repository.js";
const missing=message=>new AppError(message,404);
const conflict=message=>new AppError(message,409);
async function requireSection(id,client=db,lock=false){const row=await repo.findSection(id,client,lock);if(!row)throw missing("Video section not found.");return row;}
async function requireLecture(sectionId,id,client=db){const row=await repo.findLecture(sectionId,id,client);if(!row)throw missing("Lecture not found in this section.");return row;}
async function draft(id,tx){const section=await requireSection(id,tx,true);if(section.status!=="draft")throw conflict("Move this section to draft before editing its lectures or configuration.");return section;}
function lecture(row){const {storageProvider,storageBucket,objectKey,imagekitFileId,imageUrl,...rest}=row;return {...rest,embedUrl:previewUrl(row.videoProvider,row.videoId),hasImage:Boolean(objectKey)};}
export const listSections=repo.listSections;
export async function getSection(id){const section=await repo.sectionDetails(id);if(!section)throw missing("Video section not found.");return section;}
export async function createSection(input,userId){const row=await repo.createSection({...input,createdBy:userId});return getSection(row.id);}
export async function updateSection(id,input){
  return db.transaction(async tx=>{
    const old=await requireSection(id,tx,true);
    const changesConfig=Object.keys(input).some(key=>key!=="status");
    if(changesConfig&&old.status!=="draft"&&input.status!=="draft")throw conflict("Move this section to draft before changing its configuration.");
    const next={...old,...input};
    if(next.status==="published"){
      const summary=await repo.sectionDetails(id,tx);
      if(!summary.publishedCount)throw conflict("Publish at least one lecture before publishing this section.");
    }
    return repo.updateSection(tx,id,input);
  });
}
export async function deleteSection(id){
  await db.transaction(async tx=>{
    await requireSection(id,tx,true);
    const summary=await repo.sectionDetails(id,tx);
    if(summary.lectureCount||summary.assignmentCount)throw conflict("Remove all lectures and course assignments before deleting the section.");
    await repo.deleteSection(tx,id);
  });
}
export async function listLectures(sectionId){await requireSection(sectionId);return (await repo.listLectures(sectionId)).map(lecture);}
export async function getLecture(sectionId,id){return lecture(await requireLecture(sectionId,id));}
export async function createLecture(sectionId,input){
  return db.transaction(async tx=>{
    await draft(sectionId,tx);
    const rows=await repo.listLectures(sectionId,tx);
    if(rows.length>=500)throw conflict("A section supports at most 500 lectures.");
    return lecture(await repo.createLecture(tx,{...input,videoId:normalizeVideo(input.videoProvider,input.videoId),sectionId,displayOrder:(rows.at(-1)?.displayOrder??0)+1}));
  });
}
export async function updateLecture(sectionId,id,input){
  return db.transaction(async tx=>{await draft(sectionId,tx);await requireLecture(sectionId,id,tx);if(input.videoId!==undefined)input={...input,videoId:normalizeVideo(input.videoProvider,input.videoId)};return lecture(await repo.updateLecture(tx,sectionId,id,input));});
}
export async function deleteLecture(sectionId,id){
  await db.transaction(async tx=>{
    await draft(sectionId,tx);const row=await requireLecture(sectionId,id,tx);
    await queueCleanup(tx,objectLocation(row));await repo.deleteLecture(tx,sectionId,id);
    // Fill gaps from the deleted position, retaining the original relative order.
    const remaining=await repo.listLectures(sectionId,tx);
    for(let i=0;i<remaining.length;i++)if(remaining[i].displayOrder!==i+1)await repo.updateLecture(tx,sectionId,remaining[i].id,{displayOrder:i+1});
  });
}
export async function moveLecture(sectionId,id,direction){
  return db.transaction(async tx=>{
    await draft(sectionId,tx);
    const rows=await repo.listLectures(sectionId,tx),index=rows.findIndex(row=>row.id===id);
    if(index<0)throw missing("Lecture not found in this section.");
    const target=rows[index+(direction==="up"?-1:1)];
    if(target){
      const source=rows[index];
      await repo.updateLecture(tx,sectionId,id,{displayOrder:rows.at(-1).displayOrder+1});
      await repo.updateLecture(tx,sectionId,target.id,{displayOrder:source.displayOrder});
      await repo.updateLecture(tx,sectionId,id,{displayOrder:target.displayOrder});
    }
    return (await repo.listLectures(sectionId,tx)).map(lecture);
  });
}
export async function uploadImage(sectionId,id,file){
  const initial=await requireSection(sectionId);
  if(initial.status!=="draft")throw conflict("Move this section to draft before uploading an image.");
  await requireLecture(sectionId,id);
  const object=storage.createImageLocation(id,file.extension,"videos/thumbnails");
  await queueCleanup(db,object,new Date(Date.now()+3600000));
  const uploaded=await storage.uploadFile(object,file.bytes,file.mimeType);
  return db.transaction(async tx=>{
    await draft(sectionId,tx);const old=await requireLecture(sectionId,id,tx);
    const saved=await repo.updateLecture(tx,sectionId,id,{...object,...uploaded,fileName:file.fileName,fileSize:file.bytes.length,mimeType:file.mimeType});
    await queueCleanup(tx,objectLocation(old));await removeCleanup(tx,object);
    return lecture(saved);
  });
}
export async function removeImage(sectionId,id){
  return db.transaction(async tx=>{
    await draft(sectionId,tx);const old=await requireLecture(sectionId,id,tx);await queueCleanup(tx,objectLocation(old));
    return lecture(await repo.updateLecture(tx,sectionId,id,{storageProvider:null,storageBucket:null,objectKey:null,imagekitFileId:null,imageUrl:null,fileName:null,fileSize:null,mimeType:null}));
  });
}
export async function imageAccess(sectionId,id){const row=await requireLecture(sectionId,id);const object=objectLocation(row);if(!object)throw missing("Lecture has no image.");return {url:await storage.getSignedUrl(object),expiresIn:300};}
async function requireCourse(id,client=db,lock=false){const row=await repo.findCourse(id,client,lock);if(!row)throw missing("Course not found.");return row;}
export async function getCourseSections(id){return {course:await requireCourse(id),sections:await repo.listAssignments(id)};}
export async function assignSections(id,sectionIds){
  return db.transaction(async tx=>{
    const course=await requireCourse(id,tx,true),rows=await repo.lockSections(tx,sectionIds);
    if(rows.length!==sectionIds.length)throw missing("Video section not found.");
    const current=await repo.listAssignments(id,tx),known=new Set(current.map(row=>row.sectionId));
    if(rows.some(row=>row.status==="archived"&&!known.has(row.id)))throw conflict("Archived sections cannot be newly assigned.");
    let order=Math.max(0,...current.map(row=>row.displayOrder));
    const entries=sectionIds.filter(sectionId=>!known.has(sectionId)).map(sectionId=>({courseId:id,sectionId,displayOrder:++order}));
    if(entries.length)await repo.addAssignments(tx,entries);
    return {course,sections:await repo.listAssignments(id,tx)};
  });
}
export async function changeAssignment(id,sectionId,input){
  return db.transaction(async tx=>{const course=await requireCourse(id,tx,true);if(!await repo.editAssignment(tx,id,sectionId,input))throw missing("Section assignment not found.");return {course,sections:await repo.listAssignments(id,tx)};});
}
export async function unassignSection(id,sectionId){
  await db.transaction(async tx=>{await requireCourse(id,tx,true);if(!await repo.removeAssignment(tx,id,sectionId))throw missing("Section assignment not found.");});
}
