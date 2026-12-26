import {db} from "../../config/database.js";
import AppError from "../../utils/AppError.js";
import * as storage from "../../services/storage/storage.service.js";
import {objectLocation,queueCleanup,removeCleanup} from "../resources/resource.repository.js";
import * as repo from "./pyq.repository.js";
const missing=message=>new AppError(message,404);
const conflict=message=>new AppError(message,409);
async function requirePaper(id,client=db,lock=false){const row=await repo.findPaper(id,client,lock);if(!row)throw missing("PYQ paper not found.");return row;}
async function requireQuestion(paperId,id,client=db){const row=await repo.findQuestion(paperId,id,client);if(!row)throw missing("Question not found in this paper.");return row;}
async function draft(id,tx){const paper=await requirePaper(id,tx,true);if(paper.status!=="draft")throw conflict("Move this paper to draft before editing its questions or configuration.");return paper;}
function question(row){const {storageProvider,storageBucket,objectKey,imagekitFileId,imageUrl,...rest}=row;return {...rest,hasImage:Boolean(objectKey)};}
export const listPapers=repo.listPapers;
export async function getPaper(id){const paper=await repo.paperDetails(id);if(!paper)throw missing("PYQ paper not found.");return paper;}
export async function createPaper(input,userId){const row=await repo.createPaper({...input,createdBy:userId});return getPaper(row.id);}
export async function updatePaper(id,input){
  return db.transaction(async tx=>{
    const old=await requirePaper(id,tx,true);
    const changesConfig=Object.keys(input).some(key=>key!=="status");
    if(changesConfig&&old.status!=="draft"&&input.status!=="draft")throw conflict("Move this paper to draft before changing its configuration.");
    const next={...old,...input};
    if(next.status==="published"){
      const summary=await repo.paperDetails(id,tx);
      if(summary.questionCount!==next.totalQuestions)throw conflict(`Expected ${next.totalQuestions} questions; found ${summary.questionCount}. Adjust the total or add/remove questions.`);
    }
    return repo.updatePaper(tx,id,input);
  });
}
export async function deletePaper(id){
  await db.transaction(async tx=>{
    await requirePaper(id,tx,true);
    const summary=await repo.paperDetails(id,tx);
    if(summary.questionCount||summary.assignmentCount)throw conflict("Remove all questions and course assignments before deleting the paper.");
    await repo.deletePaper(tx,id);
  });
}
export async function listQuestions(paperId){await requirePaper(paperId);return (await repo.listQuestions(paperId)).map(question);}
export async function getQuestion(paperId,id){return question(await requireQuestion(paperId,id));}
export async function createQuestion(paperId,input){
  return db.transaction(async tx=>{
    await draft(paperId,tx);
    const rows=await repo.listQuestions(paperId,tx);
    if(rows.length>=500)throw conflict("A paper supports at most 500 questions.");
    return question(await repo.createQuestion(tx,{...input,paperId,displayOrder:(rows.at(-1)?.displayOrder??0)+1}));
  });
}
export async function updateQuestion(paperId,id,input){
  return db.transaction(async tx=>{await draft(paperId,tx);await requireQuestion(paperId,id,tx);return question(await repo.updateQuestion(tx,paperId,id,input));});
}
export async function deleteQuestion(paperId,id){
  await db.transaction(async tx=>{
    await draft(paperId,tx);const row=await requireQuestion(paperId,id,tx);
    await queueCleanup(tx,objectLocation(row));await repo.deleteQuestion(tx,paperId,id);
    // Fill gaps from the deleted position, retaining the original relative order.
    const remaining=await repo.listQuestions(paperId,tx);
    for(let i=0;i<remaining.length;i++)if(remaining[i].displayOrder!==i+1)await repo.updateQuestion(tx,paperId,remaining[i].id,{displayOrder:i+1});
  });
}
export async function moveQuestion(paperId,id,direction){
  return db.transaction(async tx=>{
    await draft(paperId,tx);
    const rows=await repo.listQuestions(paperId,tx),index=rows.findIndex(row=>row.id===id);
    if(index<0)throw missing("Question not found in this paper.");
    const target=rows[index+(direction==="up"?-1:1)];
    if(target){
      const source=rows[index];
      await repo.updateQuestion(tx,paperId,id,{displayOrder:rows.at(-1).displayOrder+1});
      await repo.updateQuestion(tx,paperId,target.id,{displayOrder:source.displayOrder});
      await repo.updateQuestion(tx,paperId,id,{displayOrder:target.displayOrder});
    }
    return (await repo.listQuestions(paperId,tx)).map(question);
  });
}
export async function uploadImage(paperId,id,file){
  const initial=await requirePaper(paperId);
  if(initial.status!=="draft")throw conflict("Move this paper to draft before uploading an image.");
  await requireQuestion(paperId,id);
  const object=storage.createImageLocation(id,file.extension,"pyq/questions");
  await queueCleanup(db,object,new Date(Date.now()+3600000));
  const uploaded=await storage.uploadFile(object,file.bytes,file.mimeType);
  return db.transaction(async tx=>{
    await draft(paperId,tx);const old=await requireQuestion(paperId,id,tx);
    const saved=await repo.updateQuestion(tx,paperId,id,{...object,...uploaded,fileName:file.fileName,fileSize:file.bytes.length,mimeType:file.mimeType});
    await queueCleanup(tx,objectLocation(old));await removeCleanup(tx,object);
    return question(saved);
  });
}
export async function removeImage(paperId,id){
  return db.transaction(async tx=>{
    await draft(paperId,tx);const old=await requireQuestion(paperId,id,tx);await queueCleanup(tx,objectLocation(old));
    return question(await repo.updateQuestion(tx,paperId,id,{storageProvider:null,storageBucket:null,objectKey:null,imagekitFileId:null,imageUrl:null,fileName:null,fileSize:null,mimeType:null}));
  });
}
export async function imageAccess(paperId,id){const row=await requireQuestion(paperId,id);const object=objectLocation(row);if(!object)throw missing("Question has no image.");return {url:await storage.getSignedUrl(object),expiresIn:300};}
async function requireCourse(id,client=db,lock=false){const row=await repo.findCourse(id,client,lock);if(!row)throw missing("Course not found.");return row;}
export async function getCoursePapers(id){return {course:await requireCourse(id),papers:await repo.listAssignments(id)};}
export async function assignPapers(id,paperIds){
  return db.transaction(async tx=>{
    const course=await requireCourse(id,tx,true),rows=await repo.lockPapers(tx,paperIds);
    if(rows.length!==paperIds.length)throw missing("PYQ paper not found.");
    const current=await repo.listAssignments(id,tx),known=new Set(current.map(row=>row.paperId));
    if(rows.some(row=>row.status==="archived"&&!known.has(row.id)))throw conflict("Archived papers cannot be newly assigned.");
    let order=Math.max(0,...current.map(row=>row.displayOrder));
    const entries=paperIds.filter(paperId=>!known.has(paperId)).map(paperId=>({courseId:id,paperId,displayOrder:++order}));
    if(entries.length)await repo.addAssignments(tx,entries);
    return {course,papers:await repo.listAssignments(id,tx)};
  });
}
export async function changeAssignment(id,paperId,input){
  return db.transaction(async tx=>{const course=await requireCourse(id,tx,true);if(!await repo.editAssignment(tx,id,paperId,input))throw missing("Paper assignment not found.");return {course,papers:await repo.listAssignments(id,tx)};});
}
export async function unassignPaper(id,paperId){
  await db.transaction(async tx=>{await requireCourse(id,tx,true);if(!await repo.removeAssignment(tx,id,paperId))throw missing("Paper assignment not found.");});
}
