// One-time V2 PYQ import. Default is offline dry-run; only --apply writes.
import {readFile,stat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {eq,sql} from "drizzle-orm";
import {paperCreate,questionCreate,parseImage,IMAGE_LIMIT} from "../src/modules/pyq/pyq.validation.js";

const NAMESPACE="9f505586-10cf-5f5c-b8c0-91ea63e97937";
const SOURCE_PREFIX="https://jofgujxmsxubscczjimz.supabase.co/storage/v1/object/public/artisticvicky-assets/pyq-images/";
const DATA=new URL("./data/mah-aac-cet-pyq.json",import.meta.url);
function stableId(type,id){
  const bytes=createHash("sha1").update(Buffer.from(NAMESPACE.replace(/-/g,""),"hex"))
    .update(`legacy-pyq-${type}:${id}`).digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|0x50;bytes[8]=(bytes[8]&63)|0x80;
  const h=bytes.toString("hex");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function options(args){
  const modes=args.filter(x=>["--dry-run","--check","--apply"].includes(x));
  const durations=args.filter(x=>x.startsWith("--duration-minutes="));
  const folders=args.filter(x=>x.startsWith("--images-dir="));
  if(modes.length>1||durations.length>1||folders.length>1||args.some(x=>!modes.includes(x)&&!durations.includes(x)&&!folders.includes(x)))throw new Error("Usage: node scripts/import-pyq-papers.mjs [--dry-run|--check|--apply] [--duration-minutes=60] [--images-dir=folder]");
  const durationMinutes=durations.length?Number(durations[0].split("=")[1]):60;
  if(!Number.isInteger(durationMinutes)||durationMinutes<1||durationMinutes>600)throw new Error("Duration must be a whole number from 1 to 600.");
  const folder=folders[0]?.slice("--images-dir=".length);
  if(folders.length&&!folder)throw new Error("Provide a local image folder.");
  return {mode:modes[0]??"--dry-run",durationMinutes,localDir:folder?resolve(folder):null};
}
function imageName(paper,url){
  const prefix=SOURCE_PREFIX+paper.legacyId+"/";
  if(typeof url!=="string"||!url.startsWith(prefix))throw new Error("Unexpected source image URL");
  const name=url.slice(prefix.length);
  if(!/^[a-zA-Z0-9_-]+\.(jpe?g|png|webp)$/i.test(name))throw new Error("Unexpected source image filename");
  return name;
}
export async function loadRows(durationMinutes=60){
  const data=JSON.parse(await readFile(DATA,"utf8"));
  if(!Array.isArray(data)||data.length!==21)throw new Error("Expected 21 papers");
  const pids=new Set(),qids=new Set(),labels=new Set();
  let imageCount=0,questionCount=0;
  for(const paper of data){
    if(!Number.isSafeInteger(paper.legacyId)||paper.legacyId<1||paper.id!==stableId("paper",paper.legacyId)||pids.has(paper.id))throw new Error("Invalid or repeated source paper ID");
    const form=paperCreate.safeParse({title:paper.title,year:paper.year,examDay:paper.examDay,totalQuestions:paper.totalQuestions,durationMinutes});
    if(!form.success||!Number.isFinite(Date.parse(paper.createdAt)))throw new Error(`Invalid paper ${paper.legacyId}`);
    const key=`${paper.year}:${paper.examDay??0}`;
    if(labels.has(key))throw new Error("Duplicate source year/day");
    labels.add(key);pids.add(paper.id);
    if(!Array.isArray(paper.questions)||paper.questions.length!==paper.totalQuestions)throw new Error(`Incorrect question count for paper ${paper.legacyId}`);
    paper.durationMinutes=durationMinutes;
    for(const [index,q] of paper.questions.entries()){
      if(!Number.isSafeInteger(q.legacyId)||q.legacyId<1||q.id!==stableId("question",q.legacyId)||qids.has(q.id)||q.displayOrder!==index+1)throw new Error(`Invalid source question ID/order in paper ${paper.legacyId}`);
      const parsed=questionCreate.safeParse({questionText:q.questionText,options:q.options,correctOptionId:q.correctOptionId,difficulty:q.difficulty,marks:q.marks});
      if(!parsed.success||!Number.isFinite(Date.parse(q.createdAt)))throw new Error(`Invalid question ${q.legacyId}`);
      if(q.imageUrl!==null){imageName(paper,q.imageUrl);imageCount++;}
      qids.add(q.id);questionCount++;
    }
  }
  if(questionCount!==839||imageCount!==126)throw new Error("Expected 839 questions and 126 images");
  return data;
}
const samePaper=(row,p)=>row.id===p.id&&row.title===p.title&&row.year===p.year&&row.examDay===p.examDay&&row.totalQuestions===p.totalQuestions&&row.durationMinutes===p.durationMinutes;
const sameQuestion=(row,q,p)=>row.id===q.id&&row.paperId===p.id&&row.displayOrder===q.displayOrder&&row.questionText===q.questionText&&row.correctOptionId===q.correctOptionId&&row.difficulty===q.difficulty&&row.marks===q.marks&&row.explanation===null&&Array.isArray(row.options)&&row.options.length===q.options.length&&row.options.every((o,i)=>o.id===q.options[i].id&&o.text===q.options[i].text)&&(!row.objectKey||Boolean(q.imageUrl)&&row.storageProvider==="imagekit");
const hasImage=row=>!!(row.objectKey&&row.imagekitFileId&&row.storageProvider==="imagekit");
function validateExisting(p,row,questions){
  if(!samePaper(row,p))return "Existing paper configuration differs; left unchanged";
  if(row.status==="archived")return "Existing paper is archived; left unchanged";
  const byId=new Map(p.questions.map(q=>[q.id,q]));
  if(questions.some(q=>!byId.has(q.id)||!sameQuestion(q,byId.get(q.id),p)))return "Existing question content/order differs; left unchanged";
  if(row.status==="published"&&(questions.length!==p.totalQuestions||questions.some(q=>byId.get(q.id).imageUrl&&!hasImage(q))))return "Published paper is incomplete; review manually";
  return null;
}
async function boundedDownload(url){
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(30000),headers:{Accept:"image/jpeg,image/png,image/webp"}});
  if(!response.ok||!response.body){await response.body?.cancel();throw new Error(`Image download HTTP ${response.status}`);}
  if(Number(response.headers.get("content-length"))>IMAGE_LIMIT){await response.body.cancel();throw new Error("Image exceeds 5 MiB");}
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>IMAGE_LIMIT)throw new Error("Image exceeds 5 MiB");chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return Buffer.concat(chunks);
}
// Detect actual contents, not an unreliable legacy filename extension.
function detectImageType(bytes){
  if(bytes.subarray(0,3).equals(Buffer.from([255,216,255])))return {mime:"image/jpeg",extension:"jpg"};
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {mime:"image/png",extension:"png"};
  if(bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP")return {mime:"image/webp",extension:"webp"};
  throw new Error("Unsupported image format");
}
async function sourceImage(paper,q,localDir){
  const name=imageName(paper,q.imageUrl);
  let bytes;
  if(localDir){
    const path=resolve(localDir,String(paper.legacyId),name);
    const info=await stat(path);if(!info.isFile()||info.size>IMAGE_LIMIT)throw new Error("Invalid local image or exceeds 5 MiB");
    bytes=await readFile(path);
  }else bytes=await boundedDownload(q.imageUrl);
  const {mime,extension}=detectImageType(bytes);
  return parseImage(bytes,mime,name.replace(/\.[^.]+$/,`.${extension}`));
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function verifyDelivery(service,paper,q){
  const {url}=await service.imageAccess(paper.id,q.id);
  for(let attempt=1;attempt<=3;attempt++){
    try{
      const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{Accept:"image/jpeg,image/png,image/webp"}});
      const valid=response.ok&&response.headers.get("content-type")?.startsWith("image/");
      await response.body?.cancel();if(valid)return;
    }catch{}
    if(attempt<3)await delay(2000*attempt);
  }
  throw new Error("Signed ImageKit delivery verification failed");
}
function safeError(error){
  if(error?.code==="ENOENT")return "Source image missing in local folder";
  if(["TimeoutError","AbortError"].includes(error?.name))return "Image request timed out";
  if(/^(Image download HTTP \d+|Image exceeds 5 MiB|Unsupported image format|Invalid local image or exceeds 5 MiB|Signed ImageKit delivery verification failed|Unsupported file or content does not match its type\.|Choose a JPEG, PNG or WebP image up to 5 MB\.|File storage operation failed\. Please try again\.)$/.test(error?.message??""))return error.message;
  return "Operation failed; check database/storage configuration and retry";
}
export async function run(args=process.argv.slice(2)){
  const config=options(args),papers=await loadRows(config.durationMinutes);
  console.log("PYQ papers:",papers.length,"Questions:",839,"Images:",126);
  console.log("Duration assumption:",config.durationMinutes,"minutes per paper (old export has no duration).");
  console.table(papers.map(p=>({oldId:p.legacyId,year:p.year,day:p.examDay??"-",questions:p.totalQuestions,images:p.questions.filter(q=>q.imageUrl).length})));
  if(config.mode==="--dry-run"){console.log("DRY RUN PASSED. No database, network or storage changes.");return;}
  const {db,pool}=await import("../src/config/database.js");
  try{
    const {pyqPapers:pt,pyqQuestions:qt}=await import("../src/db/schema.js");
    const allPapers=await db.select().from(pt),byId=new Map(allPapers.map(p=>[p.id,p]));
    const findQuestions=(client,id)=>client.select().from(qt).where(eq(qt.paperId,id));
    const conflicts=[],ready=[];
    for(const paper of papers){
      const row=byId.get(paper.id);
      if(!row){
        const duplicate=allPapers.some(r=>r.title.trim().toLowerCase()===paper.title.toLowerCase()&&r.year===paper.year&&r.examDay===paper.examDay);
        if(duplicate)conflicts.push({paper:paper.legacyId,reason:"Existing paper with same title/year/day but different ID; left unchanged"});
        else ready.push(paper);
        continue;
      }
      const reason=validateExisting(paper,row,await findQuestions(db,paper.id));
      if(reason)conflicts.push({paper:paper.legacyId,reason});else ready.push(paper);
    }
    console.log("Existing matching papers:",ready.filter(p=>byId.has(p.id)).length,"New papers:",ready.filter(p=>!byId.has(p.id)).length,"Conflicts:",conflicts.length);
    if(conflicts.length)console.log(JSON.stringify(conflicts,null,2));
    if(config.mode==="--check"){console.log("CHECK COMPLETE. Nothing was changed.");if(conflicts.length)process.exitCode=1;return;}
    const service=await import("../src/modules/pyq/pyq.service.js");
    const endpoint=new URL(process.env.IMAGEKIT_URL_ENDPOINT);
    if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw new Error("Invalid ImageKit URL endpoint");
    const summary={totalPapers:21,totalQuestions:839,totalImages:126,newPapers:0,newQuestions:0,newImages:0,publishedPapers:0,readyQuestions:0,readyImages:0,failed:[...conflicts]};
    for(const paper of ready){
      try{
        // Lock a matching paper and import missing question rows atomically.
        const state=await db.transaction(async tx=>{
          let [row]=await tx.select().from(pt).where(eq(pt.id,paper.id)).for("update");
          let newPaper=0;
          if(!row){
            [row]=await tx.insert(pt).values({id:paper.id,title:paper.title,year:paper.year,examDay:paper.examDay,totalQuestions:paper.totalQuestions,durationMinutes:paper.durationMinutes,status:"draft",createdAt:sql`${paper.createdAt}::timestamptz`}).returning();
            newPaper=1;
          }
          const current=await findQuestions(tx,paper.id),reason=validateExisting(paper,row,current);
          if(reason)return {reason,newPaper:0,newQuestions:0};
          if(row.status==="published")return {published:true,newPaper:0,newQuestions:0};
          const known=new Set(current.map(q=>q.id)),missing=paper.questions.filter(q=>!known.has(q.id));
          if(missing.length)await tx.insert(qt).values(missing.map(q=>({id:q.id,paperId:paper.id,questionText:q.questionText,options:q.options,correctOptionId:q.correctOptionId,difficulty:q.difficulty,marks:q.marks,displayOrder:q.displayOrder,createdAt:sql`${q.createdAt}::timestamptz`})));
          return {published:false,newPaper,newQuestions:missing.length};
        });
        if(state.reason){summary.failed.push({paper:paper.legacyId,reason:state.reason});continue;}
        summary.newPapers+=state.newPaper;summary.newQuestions+=state.newQuestions;
        const imageQuestions=paper.questions.filter(q=>q.imageUrl);
        if(state.published){
          summary.publishedPapers++;summary.readyQuestions+=paper.totalQuestions;summary.readyImages+=imageQuestions.length;
          console.log(`Paper ${paper.year}${paper.examDay?" Day "+paper.examDay:""}: already published`);continue;
        }
        const current=new Map((await findQuestions(db,paper.id)).map(q=>[q.id,q]));
        let complete=true;
        for(const q of imageQuestions){
          try{
            const existing=current.get(q.id);
            if(!existing||!sameQuestion(existing,q,paper))throw new Error("Question changed");
            if(!hasImage(existing)){await service.uploadImage(paper.id,q.id,await sourceImage(paper,q,config.localDir));summary.newImages++;}
            await verifyDelivery(service,paper,q);
            summary.readyImages++;
          }catch(error){complete=false;const reason=safeError(error);summary.failed.push({paper:paper.legacyId,question:q.legacyId,reason});console.log(`Paper ${paper.legacyId}, question ${q.legacyId}: ${reason}`);}
        }
        if(complete){
          // Validate every row before publication; the service also enforces exact count.
          const latest=await findQuestions(db,paper.id);
          const [row]=await db.select().from(pt).where(eq(pt.id,paper.id));
          if(!row||row.status!=="draft"||validateExisting(paper,row,latest)||latest.length!==paper.totalQuestions||latest.some(q=>paper.questions.find(s=>s.id===q.id)?.imageUrl&&!hasImage(q)))throw new Error("Paper changed");
          await service.updatePaper(paper.id,{status:"published"});
          summary.publishedPapers++;summary.readyQuestions+=paper.totalQuestions;
          console.log(`Paper ${paper.year}${paper.examDay?" Day "+paper.examDay:""}: published (${paper.totalQuestions} questions)`);
        }else console.log(`Paper ${paper.legacyId}: kept draft; retry failed images`);
      }catch(error){const reason=safeError(error);summary.failed.push({paper:paper.legacyId,reason});console.log(`Paper ${paper.legacyId}: ${reason}`);}
    }
    console.log(JSON.stringify(summary,null,2));
    if(summary.failed.length||summary.publishedPapers!==21){process.exitCode=1;console.log("IMPORT INCOMPLETE. Fix reported failures and rerun --apply; completed papers/images are not duplicated.");}
    else console.log("IMPORT COMPLETE. All 21 papers and 839 questions published, 126 images ready.");
  }finally{await pool.end();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await run();}
  catch(error){const safe=/^(Usage:|Duration must|Provide a local|Expected |Invalid paper|Invalid source|Invalid or repeated|Invalid question|Incorrect question count|Duplicate source|Unexpected source|Invalid ImageKit URL endpoint)/.test(error?.message??"");console.error(safe?error.message:"Import stopped. Check DATABASE_URL, migration 0008 and ImageKit configuration.");process.exitCode=1;}
}
