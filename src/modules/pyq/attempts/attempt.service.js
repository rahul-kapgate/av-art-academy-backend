import { db } from "../../../config/database.js";
import AppError from "../../../utils/AppError.js";
import { getSignedUrl } from "../../../services/storage/storage.service.js";
import * as repo from "./attempt.repository.js";

const conflict = message => new AppError(message,409);
const notFound = message => new AppError(message,404);
const deny = () => new AppError("Active enrollment and the PYQ Tests module are required.",403);
const isExpired = (row,now) => row.status==="in_progress" && row.deadlineAt<=now;

// Return only explicitly allowed values. Source IDs, storage keys and answers
// are never serialized in an ongoing test response.
export function safeQuestion(row) {
  return {
    id:row.id,position:row.position,questionText:row.questionText,
    options:row.options.map(({id,text})=>({id,text})),difficulty:row.difficulty,
    marks:row.marks,hasImage:Boolean(row.objectKey),selectedOptionId:row.selectedOptionId,
    markedForReview:row.markedForReview,answeredAt:row.answeredAt,
  };
}
function summary(row,now) {
  return {
    id:row.id,courseId:row.courseId,status:row.status,totalQuestions:row.totalQuestions,
    paperId:row.paperId,paperTitle:row.paperTitle,paperYear:row.paperYear,examDay:row.examDay,totalMarks:row.totalMarks,
    durationMinutes:row.durationMinutes,startedAt:row.startedAt,deadlineAt:row.deadlineAt,
    completedAt:row.completedAt,score:row.score,correctCount:row.correctCount,
    incorrectCount:row.incorrectCount,unansweredCount:row.unansweredCount,
    remainingSeconds:row.status==="in_progress"?Math.max(0,Math.ceil((row.deadlineAt-now)/1000)):0,
    serverNow:now,
  };
}
function snapshot(row,index) {
  // Strip any unknown option fields at the point of snapshotting as well.
  if (!Array.isArray(row.options) || row.options.length<2 || row.options.length>8
    || row.options.some(o=>!Number.isInteger(o?.id)||typeof o?.text!=="string"||!o.text.trim())
    || new Set(row.options.map(o=>o.id)).size!==row.options.length
    || !row.options.some(o=>o.id===row.correctOptionId)) {
    throw conflict("The paper contains an invalid question. Contact the academy.");
  }
  return {
    sourceQuestionId:row.id,position:index+1,questionText:row.questionText,
    options:row.options.map(({id,text})=>({id,text})),correctOptionId:row.correctOptionId,
    difficulty:row.difficulty,marks:row.marks,explanation:row.explanation,
    storageProvider:row.storageProvider,storageBucket:row.storageBucket,objectKey:row.objectKey,
  };
}

// Dependency injection lets tests use an isolated PostgreSQL-compatible database
// and deterministic time, never a student's actual database.
export function createPyqTestService(database=db,{clock=()=>new Date(),sign=getSignedUrl}={}) {
  async function authorize(tx,userId,courseId) {
    const access=await repo.lockEntitlement(tx,userId,courseId,clock);
    if(!access || (access.expiresAt && access.expiresAt<=clock()))throw deny();
    return access;
  }
  function recheckAccess(access,now) {
    if(access.expiresAt && access.expiresAt<=now)throw deny();
  }
  async function finalize(tx,row,now,requested=false) {
    if(row.status!=="in_progress")return row;
    const expired=isExpired(row,now);
    if(!expired&&!requested)return row;
    const questions=await repo.attemptQuestions(tx,row.id);
    if(questions.length!==row.totalQuestions)throw new AppError("Attempt question snapshot is incomplete.",500);
    let correctCount=0,incorrectCount=0,unansweredCount=0,score=0;
    for(const q of questions) {
      if(q.selectedOptionId===null)unansweredCount++;
      else if(q.selectedOptionId===q.correctOptionId){correctCount++;score+=q.marks;}
      else incorrectCount++;
    }
    return repo.updateAttempt(tx,row.id,{
      status:expired?"expired":"submitted",completedAt:expired?row.deadlineAt:now,
      score,correctCount,incorrectCount,unansweredCount,updatedAt:now,
    });
  }
  async function getOwned(tx,userId,courseId,id) {
    const row=await repo.ownedAttempt(tx,userId,courseId,id);
    if(!row)throw notFound("PYQ test attempt not found.");
    return row;
  }
  async function detail(tx,row,now) {
    return {attempt:summary(row,now),questions:(await repo.attemptQuestions(tx,row.id)).map(safeQuestion)};
  }
  async function currentAttempt(tx,userId,courseId) {
    const row=await repo.activeAttempt(tx,userId,courseId);
    if(!row)return null;
    // Time is checked again after acquiring the attempt lock.
    const current=await finalize(tx,row,clock());
    return current.status==="in_progress"?current:null;
  }
  return {
    availability:(userId,courseId)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const active=await currentAttempt(tx,userId,courseId);
      const papers=await repo.assignedPapers(tx,courseId);
      const now=clock();recheckAccess(access,now);
      const current=active?await finalize(tx,active,now):null;
      return {papers,activeAttempt:current?.status==="in_progress"?summary(current,now):null};
    }),
    start:(userId,courseId,paperId)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const active=await currentAttempt(tx,userId,courseId);
      if(active) {
        const now=clock();recheckAccess(access,now);
        const current=await finalize(tx,active,now);
        if(current.status==="in_progress") {
          if(current.paperId!==paperId)return {blocked:"Resume or submit your current PYQ test before starting another paper."};
          return {created:false,...await detail(tx,current,now)};
        }
      }
      const paper=await repo.assignedPaper(tx,courseId,paperId);
      if(!paper)return {missing:true};
      const selected=await repo.paperQuestions(tx,paper.id);
      if(selected.length!==paper.totalQuestions || selected.some((q,i)=>q.displayOrder!==i+1))
        return {blocked:"This paper is incomplete or its question order is invalid."};
      const snapshots=selected.map(snapshot);
      const totalMarks=snapshots.reduce((sum,q)=>sum+q.marks,0);
      const now=clock();recheckAccess(access,now);
      const row=await repo.createAttempt(tx,{
        userId,courseId,paperId:paper.id,paperTitle:paper.title,paperYear:paper.year,examDay:paper.examDay,
        totalQuestions:paper.totalQuestions,durationMinutes:paper.durationMinutes,totalMarks,
        startedAt:now,deadlineAt:new Date(now.getTime()+paper.durationMinutes*60000),
      },snapshots);
      return {created:true,...await detail(tx,row,now)};
    }).then(value=>{if(value.blocked)throw conflict(value.blocked);if(value.missing)throw notFound("Published PYQ paper not assigned to this course.");return value;}),
    get:(userId,courseId,id)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const row=await getOwned(tx,userId,courseId,id);
      const now=clock();recheckAccess(access,now);
      return detail(tx,await finalize(tx,row,now),now);
    }),
    save:(userId,courseId,id,questionId,input)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const row=await getOwned(tx,userId,courseId,id);
      let now=clock();recheckAccess(access,now);
      const current=await finalize(tx,row,now);
      if(current.status!=="in_progress")return {closed:true};
      const question=await repo.attemptQuestion(tx,id,questionId);
      if(!question)throw notFound("Attempt question not found.");
      if(input.selectedOptionId!==undefined && input.selectedOptionId!==null &&
        !question.options.some(option=>option.id===input.selectedOptionId))throw new AppError("Select a valid option.",400);
      // Recheck immediately before writing. Never trust a client timestamp.
      now=clock();recheckAccess(access,now);
      if(isExpired(row,now)){await finalize(tx,row,now);return {closed:true};}
      const updated=await repo.updateQuestion(tx,id,questionId,{
        ...(input.selectedOptionId!==undefined?{selectedOptionId:input.selectedOptionId,answeredAt:input.selectedOptionId===null?null:now}:{}),
        ...(input.markedForReview!==undefined?{markedForReview:input.markedForReview}:{}),
        updatedAt:now,
      });
      return {attempt:summary(row,now),question:safeQuestion(updated)};
    }).then(value=>{if(value.closed)throw conflict("This attempt has finished. Open the result.");return value;}),
    submit:(userId,courseId,id)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const row=await getOwned(tx,userId,courseId,id);
      const now=clock();recheckAccess(access,now);
      return {attempt:summary(await finalize(tx,row,now,true),now)};
    }),
    result:(userId,courseId,id)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const row=await getOwned(tx,userId,courseId,id);
      const now=clock();recheckAccess(access,now);
      const finalized=await finalize(tx,row,now);
      if(finalized.status==="in_progress")throw conflict("Submit the attempt before viewing answers.");
      const questions=await repo.attemptQuestions(tx,id);
      return {attempt:summary(finalized,now),questions:questions.map(q=>({
        ...safeQuestion(q),correctOptionId:q.correctOptionId,explanation:q.explanation,
        isCorrect:q.selectedOptionId===null?null:q.selectedOptionId===q.correctOptionId,
      }))};
    }),
    history:(userId,courseId,query)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      await currentAttempt(tx,userId,courseId);
      const {rows,pagination}=await repo.history(tx,userId,courseId,query);
      const now=clock();recheckAccess(access,now);
      return {attempts:rows.map(row=>summary(row,now)),pagination};
    }),
    image:async(userId,courseId,id,questionId)=>{
      const object=await database.transaction(async tx=>{
        const access=await authorize(tx,userId,courseId);
        const row=await getOwned(tx,userId,courseId,id);
        const now=clock();recheckAccess(access,now);
        await finalize(tx,row,now);
        const q=await repo.attemptQuestion(tx,id,questionId);
        if(!q?.objectKey) return null;
        return {storageProvider:q.storageProvider,storageBucket:q.storageBucket,objectKey:q.objectKey};
      });
      if(!object)throw notFound("Attempt question image not found.");
      return {url:await sign(object),expiresIn:300};
    },
    // Multiple backend instances can run this safely; skip locked attempts so
    // scoring never races a final answer or another expiry worker.
    expireDue:(limit=25)=>database.transaction(async tx=>{
      const now=clock(),rows=await repo.overdueAttempts(tx,now,limit);
      for(const row of rows)await finalize(tx,row,now);
      return rows.length;
    }),
  };
}
export const pyqTestService=createPyqTestService();
