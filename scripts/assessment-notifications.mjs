import { pool } from "../src/config/database.js";
import { env } from "../src/config/env.js";
import { sendEmail } from "../src/services/email/email.client.js";
import { renderEmail } from "../src/services/email/templates/layout.js";
const client = await pool.connect();
try {
  const {
    rows: [{ locked }],
  } = await client.query("select pg_try_advisory_lock(8491402) locked");
  if (locked) {
    const query = `select v.id,u.email,u.name,c.slug,a.title,s.status
 from assessment_evaluations v join assessment_submissions s on s.id=v.submission_id
 join users u on u.id=s.user_id join course_assessments x on x.id=s.assignment_id
 join assessments a on a.id=x.assessment_id join courses c on c.id=x.course_id
 join course_enrollments e on e.course_id=c.id and e.user_id=u.id
 join course_modules cm on cm.course_id=c.id join modules m on m.id=cm.module_id
 where v.notified_at is null and s.status in ('revision','evaluated') and u.account_status='active'
 and x.enabled and a.status='published' and c.status='published' and m.slug='assessments' and cm.is_enabled
 and e.status='active' and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())`;
    const { rows } = await client.query(query);
    console.log("Assessment notifications due", rows.length);
    if (process.argv.includes("--send"))
      for (const { id } of rows) {
        const {
          rows: [r],
        } = await client.query(query + " and v.id=$1", [id]);
        if (!r) continue;
        const title =
          r.status === "revision"
            ? "Your teacher requested a revision"
            : "Assessment results available";
        try {
          await sendEmail({
            type: "assessment",
            id,
            to: r.email,
            template: renderEmail({
              subject: title,
              title,
              name: r.name,
              preview: title,
              lines: ["Open your assessment to read your teacher’s feedback."],
              details: [["Assessment", r.title]],
              action: {
                label: "View assessment",
                url:
                  env.siteUrl +
                  "/my-courses/" +
                  encodeURIComponent(r.slug) +
                  "/assessments",
              },
            }),
          });
          await client.query(
            "update assessment_evaluations set notified_at=now() where id=$1",
            [id],
          );
        } catch {
          console.error("Notification failed", id);
          process.exitCode = 1;
        }
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
  }
} finally {
  client.release(true);
  await pool.end();
}
