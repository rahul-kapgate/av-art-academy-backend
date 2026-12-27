import { db } from "../../../config/database.js";
import AppError from "../../../utils/AppError.js";
import { lockLearningEntitlement } from "../../learning/learning.repository.js";
import { getSignedUrl } from "../../../services/storage/storage.service.js";
import * as repo from "./student-live.repository.js";

const conflict=message=>new AppError(message,409);
const missing=message=>new AppError(message,404);
const denied=()=>new AppError("Active enrollment and the Live Tests module are required.",403);
const total=test=>test.easyCount+test.mediumCount+test.hardCount;
const due=(attempt,now)=>attempt.status==="in_progress"&&attempt.deadlineAt<=now;
const state=(test,now)=>test.status==="cancelled"?"cancelled":now<test.startsAt?"upcoming":now<test.endsAt?"live":"ended";
function publicTest(test,now){
  return {id:test.id,title:test.title,description:test.description,state:state(test,now),
    startsAt:test.startsAt,endsAt:test.endsAt,durationMinutes:test.durationMinutes,totalQuestions:total(test),
    marksPerCorrect:1,negativeMarking:0,analysisAt:test.analysisAt,
    analysisAvailable:test.status==="published"&&Boolean(test.analysisUrl&&test.analysisAt&&now>=test.analysisAt),serverNow:now};
}
function summary(attempt,now){
  if(!attempt)return null;
  const status=due(attempt,now)?"expired":attempt.status;
  const resultAvailable=now>=attempt.deadlineAt&&attempt.status!=="in_progress";
  // Never serialize scores during a live test, including after early submission.
  return {id:attempt.id,liveTestId:attempt.liveTestId,courseId:attempt.courseId,status,
    totalQuestions:attempt.totalQuestions,startedAt:attempt.startedAt,deadlineAt:attempt.deadlineAt,
    completedAt:attempt.completedAt??(status==="expired"?attempt.deadlineAt:null),
    remainingSeconds:status==="in_progress"?Math.max(0,Math.ceil((attempt.deadlineAt-now)/1000)):0,
    resultAvailable,score:resultAvailable?attempt.score:null,correctCount:resultAvailable?attempt.correctCount:null,
    incorrectCount:resultAvailable?attempt.incorrectCount:null,unansweredCount:resultAvailable?attempt.unansweredCount:null,
    serverNow:now};
}
function safeQuestion({question:q,answer:a}){
  return {id:q.id,position:q.position,questionText:q.questionText,options:q.options.map(({id,text})=>({id,text})),
    difficulty:q.difficulty,hasImage:Boolean(q.objectKey),selectedOptionId:a?.selectedOptionId??null,
    markedForReview:a?.markedForReview??false,answeredAt:a?.answeredAt??null};
}
function accessValid(access,now){if(!access||(access.expiresAt&&access.expiresAt<=now))throw denied();}
export function createStudentLiveService(database=db,{clock=()=>new Date(),sign=getSignedUrl}={}){
  async function authorize(tx,userId,courseId){
    const access=await lockLearningEntitlement(tx,userId,courseId,clock,"live-tests");accessValid(access,clock());return access;
  }
  async function context(tx,userId,courseId,testId){
    const access=await authorize(tx,userId,courseId);
    const test=await repo.assignedTest(tx,courseId,testId);
    if(!test)throw missing("Live test not assigned to this course.");
    accessValid(access,clock());
    return {access,test};
  }
  async function finalize(tx,attempt,now,submit=false){
    if(attempt.status!=="in_progress"||(!submit&&!due(attempt,now)))return attempt;
    const rows=await repo.paper(tx,attempt);
    if(rows.length!==attempt.totalQuestions)throw new AppError("Live test paper is incomplete.",500);
    let correctCount=0,incorrectCount=0,unansweredCount=0;
    for(const {question,answer} of rows){
      if(answer?.selectedOptionId==null)unansweredCount++;
      else if(answer.selectedOptionId===question.correctOptionId)correctCount++;
      else incorrectCount++;
    }
    const expired=due(attempt,now);
    return repo.updateAttempt(tx,attempt.id,{status:expired?"expired":"submitted",completedAt:expired?attempt.deadlineAt:now,
      score:correctCount,correctCount,incorrectCount,unansweredCount,updatedAt:now});
  }
  async function owned(tx,userId,test,access){
    if(test.status!=="published")throw conflict("This live test has been cancelled.");
    const attempt=await repo.ownedAttempt(tx,userId,test.id);
    if(!attempt)throw missing("Start this live test to create your attempt.");
    const now=clock();accessValid(access,now);
    if(now<test.startsAt)throw conflict("The live test has not started.");
    return {attempt,now};
  }
  async function detail(tx,test,attempt,now){
    const rows=await repo.paper(tx,attempt);
    return {test:publicTest(test,now),attempt:summary(attempt,now),questions:rows.map(safeQuestion)};
  }
  return {
    list:(userId,courseId,query)=>database.transaction(async tx=>{
      const access=await authorize(tx,userId,courseId);
      const {rows,pagination}=await repo.listTests(tx,userId,courseId,query);
      // Use one server timestamp for the page so expiry and result fields agree.
      // Close expired attempts in deterministic order (test list is bounded).
      const now=clock();
      const results=[];
      for(const {test,attempt} of rows){
        let current=attempt;
        if(attempt&&due(attempt,now)){
          const locked=await repo.ownedAttempt(tx,userId,test.id);
          if(locked)current=await finalize(tx,locked,now);
        }
        results.push({test,attempt:current});
      }
      accessValid(access,clock());
      return {tests:results.map(({test,attempt})=>({...publicTest(test,now),attempt:summary(attempt,now)})),pagination,serverNow:now};
    }),
    getTest:(userId,courseId,testId)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      let attempt=await repo.ownedAttempt(tx,userId,test.id);
      const now=clock();accessValid(access,now);
      if(attempt)attempt=await finalize(tx,attempt,now);
      return {test:publicTest(test,now),attempt:summary(attempt,now)};
    }),
    start:(userId,courseId,testId)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      if(test.status!=="published")throw conflict("This live test has been cancelled.");
      let attempt=await repo.ownedAttempt(tx,userId,test.id),created=false;
      let now=clock();accessValid(access,now);
      if(now<test.startsAt)throw conflict("The live test has not started.");
      if(!attempt){
        if(now>=test.endsAt)throw conflict("The live test has ended. New attempts are closed.");
        if(await repo.paperCount(tx,test.id)!==total(test))throw conflict("This live test paper is incomplete.");
        now=clock();accessValid(access,now);
        if(now>=test.endsAt)throw conflict("The live test has ended. New attempts are closed.");
        // Unique student/test constraint also covers simultaneous starts from two
        // different assigned courses. The losing insert resumes the same row.
        attempt=await repo.createAttempt(tx,{liveTestId:test.id,userId,courseId,totalQuestions:total(test),startedAt:now,deadlineAt:test.endsAt});
        created=Boolean(attempt);
        if(!attempt)attempt=await repo.ownedAttempt(tx,userId,test.id);
        if(!attempt)throw new AppError("Unable to create live test attempt.",500);
      }
      now=clock();accessValid(access,now);
      return {created,...await detail(tx,test,await finalize(tx,attempt,now),now)};
    }),
    getAttempt:(userId,courseId,testId)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      const {attempt,now}=await owned(tx,userId,test,access);
      return detail(tx,test,await finalize(tx,attempt,now),now);
    }),
    save:(userId,courseId,testId,questionId,input)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      const {attempt,now}=await owned(tx,userId,test,access);
      const current=await finalize(tx,attempt,now);
      if(current.status!=="in_progress")return {closed:true};
      const row=await repo.question(tx,attempt,questionId);
      if(!row)throw missing("Question not found in this live test.");
      if(input.selectedOptionId!==undefined&&input.selectedOptionId!==null&&!row.question.options.some(o=>o.id===input.selectedOptionId))
        throw new AppError("Select a valid option.",400);
      const writeTime=clock();accessValid(access,writeTime);
      if(due(attempt,writeTime)){await finalize(tx,attempt,writeTime);return {closed:true};}
      const answer=await repo.saveAnswer(tx,attempt,questionId,{
        ...(input.selectedOptionId!==undefined?{selectedOptionId:input.selectedOptionId,answeredAt:input.selectedOptionId===null?null:writeTime}:{}),
        ...(input.markedForReview!==undefined?{markedForReview:input.markedForReview}:{}),updatedAt:writeTime,
      });
      return {attempt:summary(attempt,writeTime),question:safeQuestion({question:row.question,answer})};
    }).then(value=>{if(value.closed)throw conflict("This attempt is closed. Results are available after the live test ends.");return value;}),
    submit:(userId,courseId,testId)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      const {attempt,now}=await owned(tx,userId,test,access);
      return {test:publicTest(test,now),attempt:summary(await finalize(tx,attempt,now,true),now)};
    }),
    result:(userId,courseId,testId)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      const {attempt,now}=await owned(tx,userId,test,access);
      if(now<test.endsAt)throw conflict("Results are locked until the live test ends.");
      const finalized=await finalize(tx,attempt,now);
      const rows=await repo.paper(tx,finalized);
      return {test:publicTest(test,now),attempt:summary(finalized,now),questions:rows.map(row=>({
        ...safeQuestion(row),correctOptionId:row.question.correctOptionId,explanation:row.question.explanation,
        isCorrect:row.answer?.selectedOptionId==null?null:row.answer.selectedOptionId===row.question.correctOptionId,
      }))};
    }),
    image:async(userId,courseId,testId,questionId)=>{
      const object=await database.transaction(async tx=>{
        const {test,access}=await context(tx,userId,courseId,testId);
        const {attempt,now}=await owned(tx,userId,test,access);
        await finalize(tx,attempt,now);
        const row=await repo.question(tx,attempt,questionId);
        if(!row?.question.objectKey)return null;
        return {storageProvider:row.question.storageProvider,storageBucket:row.question.storageBucket,objectKey:row.question.objectKey};
      });
      if(!object)throw missing("Question image not found.");
      return {url:await sign(object),expiresIn:300};
    },
    analysis:(userId,courseId,testId)=>database.transaction(async tx=>{
      const {test,access}=await context(tx,userId,courseId,testId);
      const now=clock();accessValid(access,now);
      if(test.status!=="published"||!test.analysisAt||!test.analysisUrl)throw missing("Analysis class is not available.");
      if(now<test.endsAt||now<test.analysisAt)throw conflict("The analysis class has not started.");
      return {analysisAt:test.analysisAt,url:test.analysisUrl};
    }),
    expireDue:(limit=25)=>database.transaction(async tx=>{
      const now=clock(),attempts=await repo.overdue(tx,now,limit);
      for(const attempt of attempts)await finalize(tx,attempt,now);
      return attempts.length;
    }),
  };
}
export const studentLiveService=createStudentLiveService();
