import {readFileSync} from "node:fs";
import {and,eq,inArray} from "drizzle-orm";
import {masterclasses as m,courseEnrollments as e,users,roles} from "../src/db/schema.js";
import {createInput,parse,uuid,validateConfiguration,validatePublish} from "../src/modules/masterclass/masterclass.validation.js";

const [file,mode="--dry-run",...extra]=process.argv.slice(2);
if(!file||extra.length||!["--dry-run","--apply","--release-ended"].includes(mode))
  throw Error("Usage: node scripts/import-masterclasses.mjs export.json [--dry-run|--apply|--release-ended]");
const data=JSON.parse(readFileSync(file,"utf8"));
const seen=new Set();
const link=v=>!v?null:/^https:\/\//i.test(v)?v:/^[\w.-]+\.[a-z]+\//i.test(v)?"https://"+v:v;
function amount(v){
  if(!/^\d+(\.0+)?$/.test(String(v)))throw Error("Use whole rupee prices");
  return Number(v);
}
const jobs=data.courses.filter(c=>c.course_type==="masterclass").map(c=>{
  const id=String(c.id);
  if(!/^\d+$/.test(id)||seen.has(id))throw Error("Duplicate or invalid legacy ID");
  seen.add(id);
  const rows=data.masterclass_details.filter(d=>String(d.course_id)===id);
  if(rows.length!==1)throw Error("Expected one details row for "+id);
  const d=rows[0], map=data.mapping[id];
  if(!map)throw Error("Missing mapping for "+id);
  const price=amount(c.price),list=price?Math.max(price,amount(c.price_without_discount??0)):0;
  const input=parse(createInput,{
    title:c.course_name,slug:"legacy-masterclass-"+id,instructorName:map.instructorName,
    description:c.description||null,shortDescription:c.description?.trim().slice(0,500)||null,
    language:c.language,isFree:price===0,priceAmount:list,salePriceAmount:price<list?price:null,
    startsAt:d.masterclass_start_at,endsAt:d.masterclass_end_at,registrationClosesAt:d.masterclass_start_at,
    meetingProvider:d.meeting_url?d.meeting_provider||"custom":null,meetingUrl:link(d.meeting_url),
    recordingUrl:link(d.recording_link),slidesUrl:link(d.ppt_file_url),accessEndAt:map.accessEndAt??null
  });
  validateConfiguration(input);
  const approved=Object.entries(map.approvedUsers||{});
  const targets=approved.map(([old,target])=>{
    if(!Array.isArray(c.students_enrolled)||!Array.isArray(c.blocked_users)||
       !c.students_enrolled.map(String).includes(old)||c.blocked_users.map(String).includes(old))
      throw Error("Review legacy membership for "+id);
    return parse(uuid,target);
  });
  if(new Set(targets).size!==targets.length)throw Error("Duplicate student mapping");
  console.log({id,slug:input.slug,legacyStatus:d.masterclass_status,approved:targets.length,legacyCount:c.students_enrolled?.length,needsImageReview:true});
  return {id:parse(uuid,map.newId),input,targets,release:map.releaseEnded===true&&c.is_published===true&&d.masterclass_status==="completed"};
});
if(!jobs.length||new Set(jobs.map(j=>j.id)).size!==jobs.length)throw Error("Missing sessions or duplicate target IDs");
if(mode==="--dry-run")console.log("Validation only. No database connection.");
else{
  const {db,pool}=await import("../src/config/database.js");
  try{
    await db.transaction(async tx=>{
      for(const j of jobs){
        let [row]=await tx.select().from(m).where(eq(m.id,j.id)).for("update");
        if(row&&(row.slug!==j.input.slug||row.startsAt.getTime()!==j.input.startsAt.getTime()))throw Error("Legacy target conflict");
        if(mode==="--release-ended"){
          if(!j.release)continue;
          if(!row||row.endsAt>new Date())throw Error("Session is missing or has not ended");
          if(row.status==="published")continue;
          if(row.status!=="draft")throw Error("Only drafts can be released");
          validatePublish(row);
          await tx.update(m).set({status:"published",publishedAt:new Date(),updatedAt:new Date()}).where(eq(m.id,j.id));
          continue;
        }
        if(!row)[row]=await tx.insert(m).values({...j.input,id:j.id,status:"draft"}).returning();
        if(row.status!=="draft")throw Error("Existing non-draft session. No changes made.");
        if(!j.targets.length)continue;
        const valid=await tx.select({id:users.id}).from(users).innerJoin(roles,eq(roles.id,users.roleId))
          .where(and(inArray(users.id,j.targets),eq(roles.slug,"user"),eq(users.accountStatus,"active")));
        if(valid.length!==j.targets.length)throw Error("Missing or inactive student");
        for(const userId of j.targets){
          const [existing]=await tx.select().from(e).where(and(eq(e.masterclassId,j.id),eq(e.userId,userId)));
          if(existing)continue;
          if(row.accessEndAt&&row.accessEndAt<=new Date())throw Error("Expired access. Remove expired users from mapping.");
          await tx.insert(e).values({userId,masterclassId:j.id,source:"manual",status:"active",startsAt:new Date(),expiresAt:row.accessEndAt});
        }
      }
    });
    console.log("Transaction committed",mode);
  }finally{await pool.end();}
}
