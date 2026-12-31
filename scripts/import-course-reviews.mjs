// Reads a Supabase CSV export locally. Dry-run never opens a DB connection.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import pg from "pg";
import "dotenv/config";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idPattern=/^[1-9][0-9]*$/;
export function parseCsv(text){
  text=text.replace(/^\uFEFF/,"");
  let field="",row=[],rows=[],quoted=false,closed=false;
  const fieldEnd=()=>{row.push(field);field="";closed=false;};
  const rowEnd=()=>{fieldEnd();if(row.some(x=>x!==""))rows.push(row);row=[];};
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=ch;continue;}
    if(ch===","){fieldEnd();continue;}
    if(ch==="\r"||ch==="\n"){if(ch==="\r"&&text[i+1]==="\n")i++;rowEnd();continue;}
    if(closed)throw new Error("Invalid CSV: unexpected text after quoted field.");
    if(ch==='"'){if(field!=="")throw new Error("Invalid CSV quote.");quoted=true;}else field+=ch;
  }
  if(quoted)throw new Error("Unclosed CSV quote.");
  if(row.length||field||closed)rowEnd();
  const headers=rows.shift();
  if(!headers||headers.some(h=>!h)||new Set(headers).size!==headers.length)throw new Error("Invalid CSV headers.");
  return rows.map((r,i)=>{if(r.length!==headers.length)throw new Error("CSV row "+(i+2)+" has wrong column count.");return Object.fromEntries(headers.map((h,j)=>[h,r[j]]));});
}
function must(condition,message){if(!condition)throw new Error(message);}
const timestamp=s=>typeof s==="string" && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(s)&&Number.isFinite(Date.parse(s));
export function validateRows(rows){
  const ids=new Set(),pairs=new Set();
  must(rows.length>0,"No source rows.");
  return rows.map(r=>{
    const label="Legacy review "+(r.id||"(missing id)")+": ";
    must(idPattern.test(r.id)&&idPattern.test(r.course_id)&&idPattern.test(r.user_id),label+"Invalid old numeric ID.");
    must(!ids.has(r.id),label+"Duplicate ID.");ids.add(r.id);
    const pair=r.course_id+":"+r.user_id;must(!pairs.has(pair),label+"Duplicate course/student pair.");pairs.add(pair);
    must(/^[1-5]$/.test(r.rating),label+"Rating must be 1–5.");
    must(typeof r.review_text==="string"&&r.review_text.trim().length>0&&Array.from(r.review_text).length<=2000,label+"Invalid feedback length.");
    must(["pending","approved","rejected"].includes(r.status),label+"Unknown status.");
    must(["true","false"].includes(r.is_approved)&&((r.is_approved==="true")===(r.status==="approved")),label+"Approval fields disagree.");
    must(["true","false"].includes(r.show_on_home)&&(r.show_on_home==="false"||r.status==="approved"),label+"Invalid homepage visibility.");
    must(timestamp(r.created_at)&&timestamp(r.updated_at)&&Date.parse(r.created_at)<=Date.parse(r.updated_at),label+"Invalid timestamps.");
    return {...r,rating:Number(r.rating),show_on_home:r.show_on_home==="true"};
  });
}
function readMap(path){if(!path)return {};const m=JSON.parse(readFileSync(path,"utf8"));must(m&&typeof m==="object"&&!Array.isArray(m),"Mapping file must be an object.");
  for(const [oldId,newId] of Object.entries(m))must(idPattern.test(oldId)&&typeof newId==="string"&&UUID.test(newId),"Invalid mapping for legacy ID "+oldId);
  return Object.fromEntries(Object.entries(m).map(([k,v])=>[k,v.toLowerCase()]));
}
function printSummary(rows){
  const grouped={};
  for(const r of rows){const g=grouped[r.course_id]??={oldCourse:r.course_id,total:0,approved:0,pending:0,rejected:0,home:0};g.total++;g[r.status]++;if(r.show_on_home)g.home++;}
  console.table(Object.values(grouped));
  console.log("Source rows:",rows.length,"Unique reviewers:",new Set(rows.map(r=>r.user_id)).size);
}
export async function runImport(client,rows,courseMap,userMap,{apply=false,legacyUsers=null}={}){
  // Mappings come from reviewed migration output or unique email matching
  // against the COMPLETE old users export, after explicit operator confirmation.
  const users=(await client.query("SELECT u.id,u.email FROM public.users u JOIN public.roles r ON r.id=u.role_id WHERE r.slug='user'")).rows;
  const targetUsers=new Set(users.map(u=>u.id));
  const courses=new Set((await client.query("SELECT id FROM public.courses")).rows.map(c=>c.id));
  const targetsByEmail=new Map(),oldByEmail=new Map(),oldById=new Map();
  const emailKey=x=>String(x??"").trim().toLowerCase();
  function append(map,key,value){if(key)map.set(key,[...(map.get(key)||[]),value]);}
  for(const user of users)append(targetsByEmail,emailKey(user.email),user.id);
  if(legacyUsers)for(const user of legacyUsers){
    must(idPattern.test(user.id)&&typeof user.email==="string","Legacy users export requires id,email columns.");
    must(!oldById.has(user.id),"Duplicate ID in legacy users export: "+user.id);
    oldById.set(user.id,emailKey(user.email));append(oldByEmail,emailKey(user.email),user.id);
  }
  const existing=(await client.query("SELECT id,course_id,user_id,legacy_id FROM public.course_reviews")).rows;
  const byLegacy=new Map(existing.filter(r=>r.legacy_id).map(r=>[r.legacy_id,r]));
  const byPair=new Map(existing.filter(r=>r.user_id).map(r=>[r.course_id+":"+r.user_id,r]));
  const unresolved=[],conflicts=[],matches=[],ready=[],resolvedMappings=[],used=new Set();
  for(const row of rows){
    const cid=courseMap[row.course_id];
    let uid=userMap[row.user_id];
    if(!uid&&legacyUsers){
      const email=oldById.get(row.user_id);
      const old=oldByEmail.get(email),target=targetsByEmail.get(email);
      if(email&&old?.length===1&&target?.length===1)uid=target[0];
    }
    const problem=[];
    if(!cid||!courses.has(cid))problem.push("Missing/invalid course mapping "+row.course_id);
    if(!uid||!targetUsers.has(uid))problem.push("Missing/ambiguous student mapping "+row.user_id);
    if(problem.length){unresolved.push({reviewId:row.id,reason:problem.join("; ")});continue;}
    const pair=cid+":"+uid;
    if(used.has(pair)){conflicts.push({reviewId:row.id,reason:"Multiple source reviews map to same course/student."});continue;}
    used.add(pair);
    resolvedMappings.push({reviewId:row.id,oldCourseId:row.course_id,courseId:cid,oldUserId:row.user_id,userId:uid});
    const legacy=byLegacy.get(row.id);
    if(legacy){
      if(legacy.course_id===cid&&legacy.user_id===uid)matches.push(row.id);
      else conflicts.push({reviewId:row.id,reason:"Existing legacy review has different ownership."});
      continue;
    }
    if(byPair.has(pair)){conflicts.push({reviewId:row.id,reason:"Existing review for student/course has no matching legacy ID."});continue;}
    ready.push({row,cid,uid});
  }
  const report={total:rows.length,matching:matches.length,ready:ready.length,unresolved,conflicts,resolvedMappings,inserted:0};
  if(apply&&!unresolved.length&&!conflicts.length){
    for(const {row,cid,uid} of ready){
      // Preserve timestamps/status exactly. No fabricated moderation author or enrollment.
      await client.query("INSERT INTO public.course_reviews(course_id,user_id,rating,review_text,status,show_on_home,legacy_id,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [cid,uid,row.rating,row.review_text,row.status,row.show_on_home,row.id,row.created_at,row.updated_at]);
      report.inserted++;
    }
  }
  return report;
}
async function main(){
  const {values:v}=parseArgs({options:{"dry-run":{type:"boolean"},check:{type:"boolean"},apply:{type:"boolean"},file:{type:"string"},"course-map":{type:"string"},"user-map":{type:"string"},"legacy-users":{type:"string"},"confirm-email-mapping":{type:"boolean"}}});
  must([v["dry-run"],v.check,v.apply].filter(Boolean).length===1,"Choose exactly one of --dry-run, --check or --apply.");
  const rows=validateRows(parseCsv(readFileSync(v.file||"course_reviews_rows.csv","utf8")));
  printSummary(rows);
  if(v["dry-run"]){console.log("DRY RUN PASSED. No database changes.");return;}
  must(v["course-map"],"Provide --course-map <JSON file>.");
  must(v["user-map"]||v["legacy-users"],"Provide --user-map or --legacy-users.");
  must(!v.apply||!v["legacy-users"]||v["confirm-email-mapping"],"Review unique email matches first, then use --confirm-email-mapping for apply.");
  must(process.env.DATABASE_URL,"DATABASE_URL is required.");
  const courseMap=readMap(v["course-map"]), userMap=readMap(v["user-map"]);
  const legacyUsers=v["legacy-users"]?parseCsv(readFileSync(v["legacy-users"],"utf8")):null;
  const client=new pg.Client({connectionString:process.env.DATABASE_URL});
  try{
    await client.connect();
    await client.query(v.apply?"BEGIN":"BEGIN READ ONLY");
    if(v.apply)await client.query("LOCK TABLE public.course_reviews IN SHARE ROW EXCLUSIVE MODE");
    const report=await runImport(client,rows,courseMap,userMap,{apply:!!v.apply,legacyUsers});
    console.log(JSON.stringify(report,null,2));
    if(report.unresolved.length||report.conflicts.length){await client.query("ROLLBACK");throw new Error("Resolve all missing mappings and conflicts; nothing was imported.");}
    await client.query(v.apply?"COMMIT":"ROLLBACK");
    console.log(v.apply?"IMPORT COMPLETE. Matching rows were not overwritten.":"CHECK COMPLETE. No changes.");
  }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{await client.end();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error("IMPORT FAILED:",e.code?"Database error "+e.code:e.message);process.exitCode=1;});
