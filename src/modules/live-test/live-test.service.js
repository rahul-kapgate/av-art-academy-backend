import { randomInt } from "node:crypto";
import { and, asc, count, desc, eq, inArray, exists } from "drizzle-orm";
import { db } from "../../config/database.js";
import AppError from "../../utils/AppError.js";
import { liveTests as tests, courseLiveTests as assignments, liveTestQuestions as questions,
  courses, courseModules, modules, mockQuestionBanks } from "../../db/schema.js";
import { difficultyCounts, sampleQuestions } from "../mock-test/attempts/attempt.repository.js";
import { getSignedUrl } from "../../services/storage/storage.service.js";

const conflict=message=>new AppError(message,409);
const missing=()=>new AppError("Live test not found.",404);
const bad=message=>new AppError(message,400);
const difficulty=row=>({easy:row.easyCount,medium:row.mediumCount,hard:row.hardCount});
const total=row=>row.easyCount+row.mediumCount+row.hardCount;
function summary(row,now){
  const {easyCount,mediumCount,hardCount,...rest}=row;
  const state=row.status!=="published"?row.status:now<row.startsAt?"upcoming":now<row.endsAt?"live":"ended";
  return {...rest,difficulty:{easy:easyCount,medium:mediumCount,hard:hardCount},totalQuestions:total(row),state,serverNow:now};
}
const fields=input=>{
  const {difficulty:counts,courseIds,...rest}=input;
  return {...rest,...(counts?{easyCount:counts.easy,mediumCount:counts.medium,hardCount:counts.hard}:{})};
};
function validateSchedule(row,now,requireFuture=true){
  if(requireFuture&&row.startsAt<=now)throw bad("Start time must be in the future.");
  const endsAt=new Date(row.startsAt.getTime()+row.durationMinutes*60000);
  if(row.analysisAt&&row.analysisAt<endsAt)throw bad("Analysis class must start at or after the test ends.");
  if(row.analysisUrl&&!row.analysisAt)throw bad("Set the analysis class time before adding a meeting URL.");
  return endsAt;
}
function snapshot(row,position){
  if(!Array.isArray(row.options)||row.options.length<2||row.options.length>8
     ||row.options.some(o=>!Number.isInteger(o?.id)||typeof o.text!=="string"||!o.text.trim())
     ||new Set(row.options.map(o=>o.id)).size!==row.options.length
     ||!row.options.some(o=>o.id===row.correctOptionId))throw conflict("The selected bank contains an invalid question.");
  return {sourceQuestionId:row.id,position,questionText:row.questionText,
    options:row.options.map(({id,text})=>({id,text})),correctOptionId:row.correctOptionId,
    difficulty:row.difficulty,explanation:row.explanation,
    storageProvider:row.storageProvider,storageBucket:row.storageBucket,objectKey:row.objectKey};
}
const safeAdminQuestion=({storageProvider,storageBucket,objectKey,...row})=>({...row,hasImage:Boolean(objectKey)});
function shuffle(rows){
  for(let i=rows.length-1;i>0;i--){const j=randomInt(i+1);[rows[i],rows[j]]=[rows[j],rows[i]];}
  return rows;
}

export function createLiveTestService(database=db,{clock=()=>new Date(),sign=getSignedUrl}={}){
  async function get(tx,id,lock=false){
    const query=tx.select().from(tests).where(eq(tests.id,id));
    const [row]=await (lock?query.for("update"):query);
    if(!row)throw missing();
    return row;
  }
  async function bank(tx,id){
    const [row]=await tx.select().from(mockQuestionBanks).where(eq(mockQuestionBanks.id,id)).for("share");
    if(!row)throw new AppError("Question bank not found.",404);
    if(row.status!=="active")throw conflict("Select an active question bank.");
    return row;
  }
  async function courseLinks(tx,id){
    return tx.select({id:courses.id,title:courses.title,status:courses.status}).from(assignments)
      .innerJoin(courses,eq(assignments.courseId,courses.id)).where(eq(assignments.liveTestId,id)).orderBy(asc(courses.title),asc(courses.id));
  }
  async function lockCourses(tx,ids){
    if(ids.length){
      const found=await tx.select({id:courses.id}).from(courses).where(inArray(courses.id,ids)).orderBy(asc(courses.id)).for("share");
      if(found.length!==ids.length)throw new AppError("One or more courses do not exist.",404);
    }
  }
  async function assign(tx,id,ids){
    await tx.delete(assignments).where(eq(assignments.liveTestId,id));
    if(ids.length)await tx.insert(assignments).values(ids.map(courseId=>({courseId,liveTestId:id})));
  }
  async function detail(tx,row){
    const selected=await tx.select().from(questions).where(eq(questions.liveTestId,row.id)).orderBy(asc(questions.position));
    const counts=await difficultyCounts(tx,row.bankId);
    return {test:summary(row,clock()),courses:await courseLinks(tx,row.id),
      availableQuestions:Object.assign({easy:0,medium:0,hard:0},Object.fromEntries(counts.map(c=>[c.difficulty,c.count]))),
      questions:selected.map(safeAdminQuestion)};
  }
  return {
    list:({page,limit,status,courseId})=>database.transaction(async tx=>{
      const where=and(status?eq(tests.status,status):undefined,
        courseId?exists(tx.select({id:assignments.liveTestId}).from(assignments)
          .where(and(eq(assignments.liveTestId,tests.id),eq(assignments.courseId,courseId)))):undefined);
      const [n]=await tx.select({total:count()}).from(tests).where(where);
      const rows=await tx.select().from(tests).where(where).orderBy(desc(tests.startsAt),asc(tests.id)).limit(limit).offset((page-1)*limit);
      return {tests:rows.map(row=>summary(row,clock())),pagination:{page,limit,total:n.total,totalPages:Math.ceil(n.total/limit)}};
    }),
    get:id=>database.transaction(async tx=>detail(tx,await get(tx,id))),
    create:(input,userId)=>database.transaction(async tx=>{
      await lockCourses(tx,input.courseIds);
      await bank(tx,input.bankId);
      const rowFields=fields(input),now=clock(),endsAt=validateSchedule(rowFields,now);
      const [row]=await tx.insert(tests).values({...rowFields,endsAt,createdBy:userId}).returning();
      await assign(tx,row.id,input.courseIds);
      return detail(tx,row);
    }),
    update:(id,input)=>database.transaction(async tx=>{
      const old=await get(tx,id,true);
      if(old.status==="cancelled")throw conflict("Cancelled tests are read-only.");
      if(old.status==="published"&&Object.keys(input).some(k=>!["analysisAt","analysisUrl"].includes(k)))
        throw conflict("Published papers, course assignments and test schedules are locked. Only analysis details may change.");
      if(input.courseIds)await lockCourses(tx,input.courseIds);
      if(old.status==="draft"&&input.bankId)await bank(tx,input.bankId);
      const change=fields(input),next={...old,...change},now=clock();
      const endsAt=validateSchedule(next,now,old.status==="draft");
      const [row]=await tx.update(tests).set({...change,endsAt,updatedAt:now}).where(eq(tests.id,id)).returning();
      if(input.courseIds)await assign(tx,id,input.courseIds);
      return detail(tx,row);
    }),
    publish:id=>database.transaction(async tx=>{
      const row=await get(tx,id,true);
      if(row.status==="published")return detail(tx,row); // idempotent, never resample
      if(row.status!=="draft")throw conflict("Only draft tests can be published.");
      validateSchedule(row,clock());
      const linked=await courseLinks(tx,id);
      if(!linked.length)throw conflict("Assign at least one course before publishing.");
      const ids=linked.map(c=>c.id);
      const enabled=await tx.select({id:courses.id}).from(courses)
        .innerJoin(courseModules,and(eq(courseModules.courseId,courses.id),eq(courseModules.isEnabled,true)))
        .innerJoin(modules,and(eq(modules.id,courseModules.moduleId),eq(modules.slug,"live-tests")))
        .where(and(inArray(courses.id,ids),eq(courses.status,"published"))).orderBy(asc(courses.id)).for("share",{of:[courses,courseModules]});
      if(enabled.length!==ids.length)throw conflict("All assigned courses must be published with Live Tests enabled.");
      await bank(tx,row.bankId);
      const selected=[];
      for(const [level,required] of Object.entries(difficulty(row))){
        if(!required)continue;
        const picked=await sampleQuestions(tx,row.bankId,level,required);
        if(picked.length!==required)throw conflict(`Not enough published ${level} questions: need ${required}, available ${picked.length}.`);
        selected.push(...picked);
      }
      await tx.insert(questions).values(shuffle(selected).map((q,i)=>({...snapshot(q,i+1),liveTestId:id})));
      const now=clock();
      if(now>=row.startsAt)throw conflict("The scheduled start has already passed.");
      const [saved]=await tx.update(tests).set({status:"published",publishedAt:now,updatedAt:now}).where(eq(tests.id,id)).returning();
      return detail(tx,saved);
    }),
    cancel:id=>database.transaction(async tx=>{
      const row=await get(tx,id,true),now=clock();
      if(row.status==="cancelled")return detail(tx,row);
      if(row.status!=="published"||now>=row.startsAt)throw conflict("Only a published test that has not started can be cancelled.");
      const [saved]=await tx.update(tests).set({status:"cancelled",updatedAt:now}).where(eq(tests.id,id)).returning();
      return detail(tx,saved);
    }),
    remove:id=>database.transaction(async tx=>{
      const row=await get(tx,id,true);
      if(row.status!=="draft")throw conflict("Published and cancelled tests are retained for history.");
      await tx.delete(tests).where(eq(tests.id,id));
    }),
    image:async(id,questionId)=>{
      const object=await database.transaction(async tx=>{
        const [row]=await tx.select().from(questions).where(and(eq(questions.liveTestId,id),eq(questions.id,questionId)));
        if(!row?.objectKey)throw new AppError("Question image unavailable.",404);
        return {storageProvider:row.storageProvider,storageBucket:row.storageBucket,objectKey:row.objectKey};
      });
      return {url:await sign(object),expiresIn:300};
    },
  };
}
export const liveTestService=createLiveTestService();
