import {pool} from "../src/config/database.js";
import {env} from "../src/config/env.js";
import {sendEmail} from "../src/services/email/email.client.js";
import {renderEmail} from "../src/services/email/templates/layout.js";

// Run every five minutes. No addresses or meeting links in console output.
const apply=process.argv.includes("--send");
const client=await pool.connect();
try{
  const {rows:[{locked}]}=await client.query("select pg_try_advisory_lock(7024891) as locked");
  if(locked){
    const due=`select e.id,m.title,m.starts_at,u.name,u.email,m.status
      from course_enrollments e join masterclasses m on m.id=e.masterclass_id
      join users u on u.id=e.user_id where u.account_status='active' and (
      (m.status='published' and e.status='active' and e.starts_at<=now()
       and (e.expires_at is null or e.expires_at>now()) and e.reminder_sent_at is null
       and m.starts_at>now() and m.starts_at<=now()+interval '1 hour')
      or (m.status='cancelled' and e.revoked_at=m.cancelled_at
       and e.revocation_reason='Masterclass cancelled' and e.cancellation_sent_at is null))`;
    const {rows}=await client.query(due+" order by m.starts_at");
    console.log("Due:",rows.length,apply?"Sending":"Dry run");
    if(apply)for(const {id} of rows){
      const {rows:[r]}=await client.query(due+" and e.id=$1",[id]);
      if(!r)continue;
      const cancel=r.status==="cancelled";
      const kind=cancel?"cancelled":"reminder";
      const title=cancel?"Masterclass cancelled":"Your masterclass starts soon";
      const message=cancel?"This session has been cancelled. Contact the academy about any payments.":"Open My Masterclasses to join your session.";
      try{
        await sendEmail({type:"masterclass-"+kind,id,to:r.email,template:renderEmail({
          subject:title,title,preview:message,name:r.name,lines:[message],
          details:[["Session",r.title],["Scheduled time",r.starts_at.toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST"]],
          action:cancel?{label:"Contact us",url:env.siteUrl+"/contact"}:{label:"My Masterclasses",url:env.siteUrl+"/my-courses#masterclasses"}
        })});
        const field=cancel?"cancellation_sent_at":"reminder_sent_at";
        await client.query("update course_enrollments set "+field+"=now() where id=$1",[id]);
      }catch{console.error("Notification failed",kind,id);process.exitCode=1;}
      await new Promise(resolve=>setTimeout(resolve,550));
    }
  }
}finally{client.release(true);await pool.end();}
