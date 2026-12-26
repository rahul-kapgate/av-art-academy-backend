// One-time import of the supplied V2 sections and lecture exports.
// Run with --dry-run first; only --apply changes the target database.
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {and,asc,eq,inArray,sql} from "drizzle-orm";
import {normalizeVideo} from "../src/modules/video/video.provider.js";
import {sectionCreate,lectureCreate} from "../src/modules/video/video.validation.js";
import {videoSections,videoLectures,courseVideoSections,courses} from "../src/db/schema.js";

const source=new URL("./data/legacy-video-lessons.json",import.meta.url);
const oldCourses=[1,27];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function stableId(kind,legacyId){
  const bytes=createHash("sha1").update(Buffer.from("9f50558610cf5f5cb8c091ea63e97937","hex"))
    .update(`legacy-video-${kind}:${legacyId}`).digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|0x50;bytes[8]=(bytes[8]&63)|0x80;
  const h=bytes.toString("hex");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function parseArgs(args){
  let mode="--dry-run", hasMode=false;
  const mappings=new Map();
  for(const arg of args){
    if(["--dry-run","--check","--apply"].includes(arg)&&!hasMode){mode=arg;hasMode=true;continue;}
    const m=/^--course-(1|27)=(.+)$/.exec(arg);
    if(m&&uuid.test(m[2])&&!mappings.has(Number(m[1]))){mappings.set(Number(m[1]),m[2].toLowerCase());continue;}
    throw Error("Usage: node scripts/import-video-lessons.mjs [--dry-run|--check|--apply] [--course-1=UUID] [--course-27=UUID]");
  }
  return {mode,mappings};
}
const date=value=>{
  const d=new Date(value);
  if(typeof value!=="string"||!Number.isFinite(d.getTime()))throw Error("Invalid export timestamp.");
  return d;
};
export async function loadRows(){
  const data=JSON.parse(await readFile(source,"utf8")), sids=new Set(), vids=new Set();
  if(!Array.isArray(data)||data.length!==9)throw Error("Expected 9 source sections.");
  for(const s of data){
    if(!Number.isSafeInteger(s.legacyId)||s.legacyId<1||sids.has(s.legacyId)||!oldCourses.includes(s.legacyCourseId))throw Error("Invalid or repeated legacy section ID.");
    sids.add(s.legacyId);
    const fields=sectionCreate.parse({title:s.title,description:s.description});
    s.row={...fields,id:stableId("section",s.legacyId),createdAt:date(s.createdAt),status:"published"};
    if(!Array.isArray(s.lectures)||!s.lectures.length)throw Error(`Section ${s.legacyId} has no lectures.`);
    for(const [i,v] of s.lectures.entries()){
      if(!Number.isSafeInteger(v.legacyId)||v.legacyId<1||vids.has(v.legacyId)||v.displayOrder!==i+1)throw Error("Invalid or repeated legacy lecture ID/order.");
      vids.add(v.legacyId);
      const fields=lectureCreate.parse({title:v.title,description:v.description,videoProvider:"youtube",videoId:normalizeVideo("youtube",v.sourceUrl),durationSeconds:v.durationSeconds,isFreePreview:v.isFreePreview,status:"published"});
      v.row={...fields,id:stableId("lecture",v.legacyId),sectionId:s.row.id,displayOrder:v.displayOrder,createdAt:date(v.createdAt)};
    }
  }
  if(vids.size!==103)throw Error("Expected 103 source lectures.");
  return data;
}
const same=(existing,wanted,fields)=>fields.every(f=>existing[f]===wanted[f]);
const sectionFields=["title","description","status"];
const lectureFields=["sectionId","title","description","videoProvider","videoId","durationSeconds","isFreePreview","status","displayOrder"];
export async function importRows(db,data,mappings,apply){
  return db.transaction(async tx=>{
    // Serialize this importer. All writes are committed together or rolled back.
    if(apply)await tx.execute(sql`select pg_advisory_xact_lock(618253809)`);
    const targetIds=[...new Set(mappings.values())].sort();
    const targets=targetIds.length?await tx.select({id:courses.id,title:courses.title}).from(courses).where(inArray(courses.id,targetIds)).orderBy(asc(courses.id)).for("update"):[];
    for(const [oldId,id] of mappings){
      const course=targets.find(c=>c.id===id);
      if(!course)throw Error(`Target course for old ID ${oldId} not found: ${id}`);
      console.log(`Old course ${oldId} -> ${course.title} (${id})`);
    }
    const summary={newSections:0,newLectures:0,matchingSections:0,matchingLectures:0,newAssignments:0,existingAssignments:0,unmappedSections:0};
    const plans=[];
    for(const s of data){
      const existing=(await tx.select().from(videoSections).where(eq(videoSections.id,s.row.id)).for("update"))[0];
      const ids=s.lectures.map(v=>v.row.id);
      const rows=await tx.select().from(videoLectures).where(inArray(videoLectures.id,ids));
      if(existing){
        if(!same(existing,s.row,sectionFields))throw Error(`Imported section ${s.legacyId} differs from source; no changes made.`);
        if(rows.length!==ids.length)throw Error(`Imported section ${s.legacyId} is missing lecture rows; review manually.`);
        for(const v of s.lectures){
          const row=rows.find(r=>r.id===v.row.id);
          if(!same(row,v.row,lectureFields))throw Error(`Imported lecture ${v.legacyId} differs from source; no changes made.`);
        }
        summary.matchingSections++;summary.matchingLectures+=rows.length;
      }else{
        if(rows.length)throw Error(`Existing lecture ID conflict in section ${s.legacyId}.`);
        summary.newSections++;summary.newLectures+=s.lectures.length;
      }
      const courseId=mappings.get(s.legacyCourseId);
      if(courseId){
        const assigned=(await tx.select().from(courseVideoSections).where(and(eq(courseVideoSections.courseId,courseId),eq(courseVideoSections.sectionId,s.row.id))))[0];
        if(assigned)summary.existingAssignments++;
        else summary.newAssignments++;
        plans.push({s,existing,courseId,assigned});
      }else{
        summary.unmappedSections++;plans.push({s,existing});
      }
    }
    if(!apply)return summary;
    for(const {s,existing,courseId,assigned} of plans){
      if(!existing){
        await tx.insert(videoSections).values(s.row);
        await tx.insert(videoLectures).values(s.lectures.map(v=>v.row));
      }
      if(courseId&&!assigned){
        const [row]=await tx.select({max:sql`coalesce(max(display_order),0)::int`.mapWith(Number)}).from(courseVideoSections).where(eq(courseVideoSections.courseId,courseId));
        await tx.insert(courseVideoSections).values({courseId,sectionId:s.row.id,displayOrder:row.max+1});
      }
    }
    return summary;
  });
}
async function main(){
  const {mode,mappings}=parseArgs(process.argv.slice(2)),data=await loadRows();
  console.log("Sections:",data.length,"Lectures:",data.reduce((n,s)=>n+s.lectures.length,0));
  console.log("All videos: YouTube. No custom thumbnails or durations in source.");
  console.log("Old timestamps interpreted as UTC, order by original created_at then legacy ID.");
  console.table(data.map(s=>({oldSection:s.legacyId,oldCourse:s.legacyCourseId,title:s.title,lectures:s.lectures.length,assignment:mappings.has(s.legacyCourseId)?"mapped":"manual"})));
  if(mode==="--dry-run"){console.log("DRY RUN PASSED. No database, network or storage changes.");return;}
  const {db,pool}=await import("../src/config/database.js");
  try{
    const result=await importRows(db,data,mappings,mode==="--apply");
    console.log(JSON.stringify(result,null,2));
    console.log(mode==="--apply"?"IMPORT COMPLETE. Existing matching rows were not duplicated.":"CHECK COMPLETE. Nothing was changed.");
    if(result.unmappedSections)console.log("Assign unmapped sections manually in Course Management, or rerun with --course-1 / --course-27 mappings.");
  }finally{await pool.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error("IMPORT FAILED:",e.message);process.exitCode=1;});
