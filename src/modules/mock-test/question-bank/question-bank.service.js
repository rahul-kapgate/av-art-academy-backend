import { createHash } from "node:crypto";
import { db } from "../../../config/database.js";
import AppError from "../../../utils/AppError.js";
import * as storage from "../../../services/storage/storage.service.js";
import { objectLocation, queueCleanup, removeCleanup } from "../../resources/resource.repository.js";
import * as repo from "./question-bank.repository.js";

const questionHash=text=>createHash("sha256").update(text.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase()).digest("hex");
const uniqueError=(error,constraint,message)=>{
  const pg=error.cause??error;
  if(pg.code==="23505"&&pg.constraint===constraint) throw new AppError(message,409);
  throw error;
};
async function requireBank(id,tx=db,lock=false) {
  const row=await repo.findBank(id,tx,lock);
  if(!row) throw new AppError("Question bank not found.",404);
  return row;
}
async function requireQuestion(bankId,id,tx=db,lock=false) {
  const row=await repo.findQuestion(bankId,id,tx,lock);
  if(!row) throw new AppError("Question not found in this bank.",404);
  return row;
}
async function requireCourse(id,tx=db,lock=false) {
  const row=await repo.findCourse(id,tx,lock);
  if(!row) throw new AppError("Course not found.",404);
  return row;
}
const requireActive=bank=>{if(bank.status!=="active")throw new AppError("Reactivate the question bank first.",409);};
function adminQuestion(row) {
  const {questionHash,storageProvider,storageBucket,objectKey,imagekitFileId,imageUrl,...rest}=row;
  return {...rest,hasImage:Boolean(objectKey)};
}
export const listBanks=repo.listBanks;
export async function getBank(id) {
  const row=await repo.bankDetails(id);
  if(!row)throw new AppError("Question bank not found.",404);
  return row;
}
export async function createBank(input,userId) {
  try {
    const row=await repo.createBank({...input,createdBy:userId});
    return getBank(row.id);
  } catch(error){uniqueError(error,"mock_banks_name_unique","A question bank with that name already exists.");}
}
export async function updateBank(id,input) {
  try {
    return await db.transaction(async tx=>{
      await requireBank(id,tx,true);
      await repo.updateBank(id,input,tx);
      return repo.bankDetails(id,tx);
    });
  } catch(error){uniqueError(error,"mock_banks_name_unique","A question bank with that name already exists.");}
}
export async function deleteBank(id) {
  await db.transaction(async tx=>{
    await requireBank(id,tx,true);
    if(await repo.bankInUse(tx,id))throw new AppError("Remove all questions, course assignments and draft live tests before deleting this bank. Published live tests retain their bank reference.",409);
    await repo.deleteBank(tx,id);
  });
}
export async function listQuestions(bankId,query) {
  await requireBank(bankId);
  return repo.listQuestions(bankId,query);
}
export async function getQuestion(bankId,id) {return adminQuestion(await requireQuestion(bankId,id));}
export async function createQuestion(bankId,input) {
  try {
    return await db.transaction(async tx=>{
      requireActive(await requireBank(bankId,tx,true));
      return adminQuestion(await repo.createQuestion(tx,{...input,bankId,questionHash:questionHash(input.questionText)}));
    });
  } catch(error){uniqueError(error,"mock_questions_bank_hash_unique","This question already exists in the bank.");}
}
export async function updateQuestion(bankId,id,input) {
  try {
    return await db.transaction(async tx=>{
      const bank=await requireBank(bankId,tx,true);
      if(input.status==="published")requireActive(bank);
      await requireQuestion(bankId,id,tx,true);
      const update={...input,...(input.questionText!==undefined?{questionHash:questionHash(input.questionText)}:{})};
      return adminQuestion(await repo.updateQuestion(tx,bankId,id,update));
    });
  } catch(error){uniqueError(error,"mock_questions_bank_hash_unique","This question already exists in the bank.");}
}
export async function deleteQuestion(bankId,id) {
  await db.transaction(async tx=>{
    await requireBank(bankId,tx,true);
    const row=await requireQuestion(bankId,id,tx,true);
    await queueCleanup(tx,objectLocation(row));
    await repo.deleteQuestion(tx,bankId,id);
  });
}
export async function uploadImage(bankId,id,file) {
  await requireQuestion(bankId,id);
  const object=storage.createImageLocation(id,file.extension,"mock-tests/questions");
  await queueCleanup(db,object,new Date(Date.now()+3600000));
  const uploaded=await storage.uploadFile(object,file.bytes,file.mimeType);
  return db.transaction(async tx=>{
    await requireBank(bankId,tx,true);
    const row=await requireQuestion(bankId,id,tx,true);
    const saved=await repo.updateQuestion(tx,bankId,id,{...object,...uploaded,fileName:file.fileName,fileSize:file.bytes.length,mimeType:file.mimeType});
    await queueCleanup(tx,objectLocation(row));
    await removeCleanup(tx,object);
    return adminQuestion(saved);
  });
}
export async function removeImage(bankId,id) {
  return db.transaction(async tx=>{
    await requireBank(bankId,tx,true);
    const row=await requireQuestion(bankId,id,tx,true);
    await queueCleanup(tx,objectLocation(row));
    return adminQuestion(await repo.updateQuestion(tx,bankId,id,{
      storageProvider:null,storageBucket:null,objectKey:null,imagekitFileId:null,imageUrl:null,fileName:null,fileSize:null,mimeType:null,
    }));
  });
}
export async function imageAccess(bankId,id) {
  const row=await requireQuestion(bankId,id);
  const object=objectLocation(row);
  if(!object)throw new AppError("Question has no image.",404);
  return {url:await storage.getSignedUrl(object),expiresIn:300};
}
export async function getCourseBank(courseId) {
  const course=await requireCourse(courseId);
  return {course,assignment:await repo.courseBank(courseId)};
}
export async function assignBank(courseId,bankId) {
  return db.transaction(async tx=>{
    const course=await requireCourse(courseId,tx,true);
    requireActive(await requireBank(bankId,tx,true));
    return {course,assignment:await repo.assignBank(tx,courseId,bankId)};
  });
}
export async function unassignBank(courseId) {
  await db.transaction(async tx=>{
    await requireCourse(courseId,tx,true);
    await repo.unassignBank(tx,courseId);
  });
}
