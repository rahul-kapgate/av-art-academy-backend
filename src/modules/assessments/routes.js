import express from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../config/database.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import * as storage from "../../services/storage/storage.service.js";
import {
  validateFile,
  FILE_LIMIT,
  allowedMimeTypes,
} from "../resources/resource.validation.js";
const id = z.string().uuid(),
  text = z.string().trim().min(1),
  number = z.number().int().positive().max(10000);
const rows = async (t, q) => (await t.execute(q)).rows;
async function one(t, q) {
  const [r] = await rows(t, q);
  if (!r) throw new AppError("Record unavailable.", 404);
  return r;
}
function check(ok, message) {
  if (!ok) throw new AppError(message, 409);
}
const wrap = (fn) => async (req, res) => {
  try {
    res.set("Cache-Control", "private, no-store");
    const data = await fn(req, res);
    if (!res.headersSent) res.json({ success: true, data });
  } catch (e) {
    if (e instanceof z.ZodError) throw new AppError(e.issues[0].message, 400);
    throw e;
  }
};
const raw = express.raw({ type: allowedMimeTypes, limit: FILE_LIMIT });
async function upload(req, parent, save) {
  const f = validateFile(req.body, req.get("Content-Type"), "attachment");
  const object =
    f.resourceType === "image"
      ? storage.createImageLocation(parent, f.extension, "resources/images")
      : storage.createObjectLocation(parent, f.extension, "assessments");
  const result = await storage.uploadFile(object, f.bytes, f.mimeType);
  const location = {
    ...object,
    imagekitFileId: result?.imagekitFileId ?? null,
  };
  try {
    return await save({
      location,
      name: "attachment." + f.extension,
      mime: f.mimeType,
    });
  } catch (e) {
    await storage
      .deleteFile(location)
      .catch(() => console.error("Assessment upload cleanup needed", parent));
    throw e;
  }
}
async function send(res, f) {
  const bytes = await storage.readFile(f.location, FILE_LIMIT);
  res
    .set({
      "Content-Type": f.mime,
      "Content-Disposition": 'inline; filename="' + f.name + '"',
      "X-Content-Type-Options": "nosniff",
    })
    .send(bytes);
}
export const admin = express.Router();
admin.use(authenticate, requireRole("admin"));
const fields = sql`a.*,coalesce((select json_agg(k order by k.position) from assessment_criteria k where k.assessment_id=a.id),'[]') criteria,
coalesce((select json_agg(json_build_object('id',f.id,'name',f.name)) from assessment_files f where f.assessment_id=a.id),'[]') files`;
admin.get(
  "/",
  wrap(async () =>
    rows(db, sql`select ${fields} from assessments a order by created_at desc`),
  ),
);
const definition = z.strictObject({
  title: text.max(180),
  category: text.max(100),
  instructions: text.max(15000),
  minutes: number.nullable(),
  attempts: number.nullable(),
  criteria: z
    .array(z.strictObject({ label: text.max(100), marks: number }))
    .min(1)
    .max(25),
});
async function saveDefinition(req) {
  const p = definition.parse(req.body),
    marks = p.criteria.reduce((n, c) => n + c.marks, 0);
  return db.transaction(async (t) => {
    const a = req.params.id
      ? await one(
          t,
          sql`update assessments set title=${p.title},category=${p.category},instructions=${p.instructions},marks=${marks},minutes=${p.minutes},attempts=${p.attempts} where id=${id.parse(req.params.id)} and status='draft' returning id`,
        )
      : await one(
          t,
          sql`insert into assessments(title,category,instructions,marks,minutes,attempts,status,created_at) values(${p.title},${p.category},${p.instructions},${marks},${p.minutes},${p.attempts},'draft',now()) returning id`,
        );
    await t.execute(
      sql`delete from assessment_criteria where assessment_id=${a.id}`,
    );
    for (const [i, c] of p.criteria.entries())
      await t.execute(
        sql`insert into assessment_criteria(assessment_id,label,marks,position) values(${a.id},${c.label},${c.marks},${i})`,
      );
    return a;
  });
}
admin.post("/", wrap(saveDefinition));
admin.put("/:id", wrap(saveDefinition));
admin.post(
  "/:id/status",
  wrap((req) =>
    db.transaction(async (t) => {
      const status = z.enum(["published", "archived"]).parse(req.body.status);
      const a = await one(
        t,
        sql`select * from assessments where id=${id.parse(req.params.id)} for update`,
      );
      check(
        status === "published" ? a.status === "draft" : a.status !== "archived",
        "Invalid transition",
      );
      if (status === "archived")
        await one(
          t,
          sql`select 1 where not exists(select 1 from assessment_submissions s join course_assessments c on c.id=s.assignment_id where c.assessment_id=${a.id} and s.status in ('draft','submitted','reviewing','revision') and (s.status!='draft' or s.deadline is null or s.deadline>now()))`,
        );
      return one(
        t,
        sql`update assessments set status=${status} where id=${a.id} returning id`,
      );
    }),
  ),
);
admin.post(
  "/:id/files",
  raw,
  wrap((req) =>
    upload(req, id.parse(req.params.id), (f) =>
      db.transaction(async (t) => {
        const a = await one(
          t,
          sql`select id from assessments where id=${req.params.id} and status='draft' for update`,
        );
        return one(
          t,
          sql`insert into assessment_files(assessment_id,name,mime,location) values(${a.id},${f.name},${f.mime},${JSON.stringify(f.location)}::jsonb) returning id`,
        );
      }),
    ),
  ),
);
admin.get(
  "/files/:id",
  wrap(async (req, res) =>
    send(
      res,
      await one(
        db,
        sql`select * from assessment_files where id=${id.parse(req.params.id)}`,
      ),
    ),
  ),
);
admin.get(
  "/courses/:course",
  wrap((req) =>
    rows(
      db,
      sql`select * from course_assessments where course_id=${id.parse(req.params.course)}`,
    ),
  ),
);
admin.put(
  "/courses/:course/:id",
  wrap((req) =>
    db.transaction(async (t) => {
      const p = z
        .strictObject({
          enabled: z.boolean(),
          position: number,
          due_at: z.iso.datetime().nullable(),
        })
        .parse(req.body);
      const a = await one(
        t,
        sql`select id from assessments where id=${id.parse(req.params.id)} and status='published' for update`,
      );
      return one(
        t,
        sql`insert into course_assessments(course_id,assessment_id,position,due_at,enabled) values(${id.parse(req.params.course)},${a.id},${p.position},${p.due_at},${p.enabled}) on conflict(course_id,assessment_id) do update set position=excluded.position,due_at=excluded.due_at,enabled=excluded.enabled returning id`,
      );
    }),
  ),
);
import { lockLearningEntitlement } from "../learning/learning.repository.js";
export const student = express.Router({ mergeParams: true });
student.use(authenticate, requireRole("user"));
async function access(req, fn) {
  return db.transaction(async (t) => {
    const course = id.parse(req.params.course),
      user = req.user.id;
    if (
      !(await lockLearningEntitlement(
        t,
        user,
        course,
        () => new Date(),
        "assessments",
      ))
    )
      throw new AppError("Course access required.", 403);
    return fn(t, course, user);
  });
}
const owned = (req, fn) =>
  access(req, async (t, c, u) => {
    const a = await one(
      t,
      sql`select a.*,x.due_at,x.id assignment from assessments a join course_assessments x on x.assessment_id=a.id where x.course_id=${c} and x.id=${id.parse(req.params.assignment)} and x.enabled and a.status='published' for share of a,x`,
    );
    return fn(t, a, u);
  });
const history = sql`s.id,s.status,s.attempt,s.note,s.deadline,s.submitted_at,
coalesce((select json_agg(json_build_object('id',f.id,'name',f.name)) from assessment_submission_files f where f.submission_id=s.id),'[]') files`;
student.get(
  "/",
  wrap((req) =>
    access(req, async (t, c, u) => {
      const list = await rows(
        t,
        sql`select ${fields},x.id assignment,x.due_at from course_assessments x join assessments a on a.id=x.assessment_id where x.course_id=${c} and x.enabled and a.status='published' order by x.position,a.title`,
      );
      for (const a of list)
        a.history = await rows(
          t,
          sql`select ${history},
 (select json_build_object('score',v.score,'feedback',v.feedback,'corrected',v.correction is not null,
 'scores',(select json_object_agg(r.criterion_id,r.score) from assessment_evaluation_scores r where r.evaluation_id=v.id))
 from assessment_evaluations v where v.submission_id=s.id and s.status in ('revision','evaluated')) result from assessment_submissions s where s.assignment_id=${a.assignment} and s.user_id=${u} order by s.attempt desc`,
        );
      return list;
    }),
  ),
);
student.post(
  "/:assignment/start",
  wrap((req) =>
    owned(req, async (t, a, u) => {
      const [last] = await rows(
        t,
        sql`select * from assessment_submissions where user_id=${u} and assignment_id=${a.assignment} order by attempt desc limit 1 for update`,
      );
      const now = new Date();
      check(!a.due_at || now < new Date(a.due_at), "Deadline passed");
      if (
        last?.status === "draft" &&
        (!last.deadline || now < new Date(last.deadline))
      )
        return { id: last.id };
      check(
        !last || ["draft", "revision", "evaluated"].includes(last.status),
        "Awaiting evaluation",
      );
      const attempt = (last?.attempt ?? 0) + 1;
      check(
        !a.attempts || attempt <= a.attempts || last?.status === "revision",
        "Attempt limit reached",
      );
      const end = a.minutes ? new Date(+now + a.minutes * 60000) : null;
      return one(
        t,
        sql`insert into assessment_submissions(assignment_id,user_id,attempt,status,started_at,deadline) values(${a.assignment},${u},${attempt},'draft',${now},${end}) returning id`,
      );
    }),
  ),
);
function draft(req, fn) {
  return owned(req, async (t, a, u) => {
    const s = await one(
      t,
      sql`select * from assessment_submissions where id=${id.parse(req.params.sid)} and assignment_id=${a.assignment} and user_id=${u} and status='draft' for update`,
    );
    check(
      [s.deadline, a.due_at].every((d) => !d || new Date(d) > new Date()),
      "Submission deadline passed",
    );
    return fn(t, s);
  });
}
student.post(
  "/:assignment/:sid/files",
  raw,
  wrap(async (req) => {
    await draft(req, () => true);
    return upload(req, req.params.sid, (f) =>
      draft(req, async (t, s) => {
        const n = await one(
          t,
          sql`select count(*) n from assessment_submission_files where submission_id=${s.id}`,
        );
        check(+n.n < 5, "Maximum five uploads");
        return one(
          t,
          sql`insert into assessment_submission_files(submission_id,name,mime,location) values(${s.id},${f.name},${f.mime},${JSON.stringify(f.location)}::jsonb) returning id`,
        );
      }),
    );
  }),
);
student.post(
  "/:assignment/:sid/submit",
  wrap((req) =>
    draft(req, async (t, s) => {
      const note = z
        .string()
        .trim()
        .max(2000)
        .parse(req.body.note ?? "");
      check(
        (
          await rows(
            t,
            sql`select id from assessment_submission_files where submission_id=${s.id}`,
          )
        ).length,
        "Upload your work first",
      );
      return one(
        t,
        sql`update assessment_submissions set status='submitted',note=${note},submitted_at=now() where id=${s.id} returning id`,
      );
    }),
  ),
);
student.get(
  "/:assignment/files/:fid",
  wrap(async (req, res) => {
    const f = await owned(req, (t, a, u) =>
      one(
        t,
        sql`select mime,location,name from assessment_files where assessment_id=${a.id} and id=${id.parse(req.params.fid)}
 union all select f.mime,f.location,f.name from assessment_submission_files f join assessment_submissions s on s.id=f.submission_id where s.assignment_id=${a.assignment} and s.user_id=${u} and f.id=${req.params.fid}`,
      ),
    );
    return send(res, f);
  }),
);
admin.get(
  "/reviews/list",
  wrap(() =>
    rows(
      db,
      sql`select ${history},u.name student,u.email,c.title course,a.title,a.marks,a.id assessment_id,
(select json_agg(k order by k.position) from assessment_criteria k where k.assessment_id=a.id) criteria,
v.score,v.feedback,v.correction is not null corrected,
(select json_object_agg(r.criterion_id,r.score) from assessment_evaluation_scores r where r.evaluation_id=v.id) scores
from assessment_submissions s join course_assessments x on x.id=s.assignment_id join courses c on c.id=x.course_id join assessments a on a.id=x.assessment_id left join users u on u.id=s.user_id left join assessment_evaluations v on v.submission_id=s.id where s.status!='draft' order by s.submitted_at desc`,
    ),
  ),
);
admin.get(
  "/art/:id",
  wrap(async (req, res) =>
    send(
      res,
      await one(
        db,
        sql`select * from assessment_submission_files where id=${id.parse(req.params.id)}`,
      ),
    ),
  ),
);
admin.post(
  "/reviews/:sid/begin",
  wrap((req) =>
    one(
      db,
      sql`update assessment_submissions set status='reviewing' where id=${id.parse(req.params.sid)} and status='submitted' returning id`,
    ),
  ),
);
admin.post(
  "/reviews/:sid/correction",
  raw,
  wrap((req) =>
    upload(req, id.parse(req.params.sid), (f) =>
      db.transaction(async (t) => {
        const s = await one(
          t,
          sql`select id from assessment_submissions where id=${req.params.sid} and status='reviewing' for update`,
        );
        return one(
          t,
          sql`insert into assessment_evaluations(submission_id,reviewer,feedback,score,created_at,correction) values(${s.id},${req.user.id},'',0,now(),${JSON.stringify(f)}::jsonb) on conflict(submission_id) do update set correction=excluded.correction where assessment_evaluations.correction is null returning id`,
        );
      }),
    ),
  ),
);
admin.post(
  "/reviews/:sid/publish",
  wrap((req) =>
    db.transaction(async (t) => {
      const p = z
        .strictObject({
          feedback: text.max(5000),
          scores: z.record(id, z.number().int().nonnegative()),
          status: z.enum(["revision", "evaluated"]),
        })
        .parse(req.body);
      const s = await one(
        t,
        sql`select s.id,x.assessment_id from assessment_submissions s join course_assessments x on x.id=s.assignment_id where s.id=${id.parse(req.params.sid)} and s.status='reviewing' for update of s`,
      );
      const keys = await rows(
        t,
        sql`select * from assessment_criteria where assessment_id=${s.assessment_id}`,
      );
      check(
        keys.length === Object.keys(p.scores).length &&
          keys.every((k) => p.scores[k.id] <= k.marks),
        "Check each criterion score",
      );
      const score = Object.values(p.scores).reduce((n, v) => n + v, 0);
      const v = await one(
        t,
        sql`insert into assessment_evaluations(submission_id,reviewer,feedback,score,created_at) values(${s.id},${req.user.id},${p.feedback},${score},now()) on conflict(submission_id) do update set reviewer=excluded.reviewer,feedback=excluded.feedback,score=excluded.score,created_at=now() returning id`,
      );
      for (const k of keys)
        await t.execute(
          sql`insert into assessment_evaluation_scores(evaluation_id,criterion_id,score) values(${v.id},${k.id},${p.scores[k.id]})`,
        );
      return one(
        t,
        sql`update assessment_submissions set status=${p.status} where id=${s.id} returning id`,
      );
    }),
  ),
);
student.get(
  "/:assignment/:sid/correction",
  wrap(async (req, res) => {
    const f = await owned(req, (t, a, u) =>
      one(
        t,
        sql`select v.correction from assessment_evaluations v join assessment_submissions s on s.id=v.submission_id where s.assignment_id=${a.assignment} and s.user_id=${u} and s.id=${id.parse(req.params.sid)} and s.status in ('revision','evaluated') and v.correction is not null`,
      ),
    );
    return send(res, f.correction);
  }),
);
admin.get(
  "/overview/counts",
  wrap(() =>
    one(
      db,
      sql`select count(*) filter(where status='submitted')::int pending,count(*) filter(where status='reviewing')::int reviewing,count(*) filter(where status='revision')::int revisions,count(*) filter(where status='evaluated')::int evaluated from assessment_submissions`,
    ),
  ),
);
