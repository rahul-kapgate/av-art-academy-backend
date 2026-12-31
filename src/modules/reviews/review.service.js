import { and, asc, count, desc, eq, ilike, isNotNull, lte, or, sql } from "drizzle-orm";
import { courseReviews as r, courses as c, users as u, courseEnrollments as e } from "../../db/schema.js";
import AppError from "../../utils/AppError.js";

const missing = () => new AppError("Review not found.", 404);
const courseMissing = () => new AppError("Course not found.", 404);
const publicCourse = and(eq(c.status, "published"), eq(c.visibility, "public"));
const visible = and(publicCourse, eq(r.status, "approved"), isNotNull(r.userId));
const publicFields = { id: r.id, courseId: r.courseId, courseTitle: c.title, courseSlug: c.slug,
  rating: r.rating, reviewText: r.reviewText, createdAt: r.createdAt, name: u.name };
const adminFields = { ...publicFields, userId: r.userId, status: r.status, showOnHome: r.showOnHome,
  updatedAt: r.updatedAt, moderatedBy: r.moderatedBy, moderatedAt: r.moderatedAt,
  rejectionReason: r.rejectionReason, legacyId: r.legacyId };
export function publicReview(row) {
  const { name, ...review } = row;
  const parts = name?.trim().split(/\s+/).filter(Boolean) || [];
  return { ...review, name: parts.length ? parts[0] + (parts.length > 1 ? " " + Array.from(parts.at(-1))[0] + "." : "") : "Student" };
}
const pageInfo = (q, total) => ({ page:q.page, limit:q.limit, total, totalPages:Math.ceil(total/q.limit) });

export function createReviewService(db) {
  const course = async (tx, id, publicOnly = false) => {
    const [row] = await tx.select({id:c.id}).from(c).where(and(eq(c.id,id),publicOnly ? publicCourse : undefined));
    if (!row) throw courseMissing();
  };
  // Expired access still qualifies if previously activated; pending/revoked/future access does not.
  const eligible = async (tx, userId, courseId, lock = false) => {
    const q = tx.select({id:e.id}).from(e).where(and(eq(e.userId,userId),eq(e.courseId,courseId),
      eq(e.status,"active"),lte(e.startsAt,new Date())));
    const rows = await (lock ? q.for("update") : q);
    return rows.length > 0;
  };
  const ownerFilter = (uid,cid) => and(eq(r.userId,uid),eq(r.courseId,cid));
  const getOwned = async (tx, uid, cid, lock = false) => {
    const q=tx.select().from(r).where(ownerFilter(uid,cid));
    return (await (lock ? q.for("update") : q))[0] || null;
  };
  const lockedAdmin = (id, fn) => db.transaction(async tx => {
    const [current] = await tx.select().from(r).where(eq(r.id,id)).for("update");
    if (!current) throw missing();
    return fn(tx,current);
  });
  const assertVersion = (current, expectedUpdatedAt) => {
    if (current.updatedAt.toISOString() !== expectedUpdatedAt) throw new AppError("Review has changed. Refresh before moderating.",409);
  };
  const reset = {status:"pending",showOnHome:false,moderatedBy:null,moderatedAt:null,rejectionReason:null};
  const updateTime = current => new Date(Math.max(Date.now(),current.updatedAt.getTime()+1));
  async function list(q, filter, admin=false) {
    const [rows, totals] = await Promise.all([
      db.select(admin ? adminFields : publicFields).from(r).innerJoin(c,eq(c.id,r.courseId)).leftJoin(u,eq(u.id,r.userId))
        .where(filter).orderBy(desc(r.createdAt),asc(r.id)).limit(q.limit).offset((q.page-1)*q.limit),
      db.select({total:count()}).from(r).innerJoin(c,eq(c.id,r.courseId)).leftJoin(u,eq(u.id,r.userId)).where(filter)
    ]);
    return {reviews:admin ? rows : rows.map(publicReview),pagination:pageInfo(q,totals[0].total)};
  }
  async function summary(courseId) {
    await course(db,courseId,true);
    const [row] = await db.select({count:count(),average:sql`COALESCE(round(avg(${r.rating}),1),0)::float8`,
      one:sql`count(*) FILTER(WHERE ${r.rating}=1)::int`,two:sql`count(*) FILTER(WHERE ${r.rating}=2)::int`,
      three:sql`count(*) FILTER(WHERE ${r.rating}=3)::int`,four:sql`count(*) FILTER(WHERE ${r.rating}=4)::int`,
      five:sql`count(*) FILTER(WHERE ${r.rating}=5)::int`}).from(r).innerJoin(c,eq(c.id,r.courseId))
      .where(and(visible,eq(r.courseId,courseId)));
    return {count:row.count,average:row.average,distribution:{1:row.one,2:row.two,3:row.three,4:row.four,5:row.five}};
  }
  return {
    summary,
    home:q=>list(q,and(visible,eq(r.showOnHome,true))),
    async byCourse(cid,q) {await course(db,cid,true);return list(q,and(visible,eq(r.courseId,cid)));},
    async mine(uid,cid) {
      await course(db,cid);
      const [review,canReview]=await Promise.all([getOwned(db,uid,cid),eligible(db,uid,cid)]);
      return {review,canReview};
    },
    async create(uid,cid,input) {
      try { return await db.transaction(async tx=>{
        await course(tx,cid);
        if (!await eligible(tx,uid,cid,true)) throw new AppError("An eligible course enrollment is required.",403);
        if (await getOwned(tx,uid,cid,true)) throw new AppError("You already reviewed this course.",409);
        return (await tx.insert(r).values({userId:uid,courseId:cid,...input}).returning())[0];
      }); } catch(error) {
        if ((error.cause?.code || error.code)==="23505") throw new AppError("You already reviewed this course.",409);
        throw error;
      }
    },
    update:(uid,cid,input)=>db.transaction(async tx=>{
      if (!await eligible(tx,uid,cid,true)) throw new AppError("An eligible course enrollment is required.",403);
      const current=await getOwned(tx,uid,cid,true);
      if (!current) throw missing();
      if (input.rating===current.rating && input.reviewText===current.reviewText) return current;
      return (await tx.update(r).set({...input,...reset,updatedAt:updateTime(current)}).where(eq(r.id,current.id)).returning())[0];
    }),
    async remove(uid,cid) {
      const [deleted]=await db.delete(r).where(ownerFilter(uid,cid)).returning({id:r.id});
      if (!deleted) throw missing();
      return deleted;
    },
    courseOptions:()=>db.select({id:c.id,title:c.title}).from(c).orderBy(asc(c.title),asc(c.id)),
    async adminList(q) {
      const base=q.courseId ? eq(r.courseId,q.courseId) : undefined;
      const filter=and(base,q.status ? eq(r.status,q.status) : undefined,q.rating ? eq(r.rating,q.rating) : undefined,
        q.home===undefined ? undefined : eq(r.showOnHome,q.home),
        q.search ? or(ilike(u.name,"%"+q.search+"%"),ilike(c.title,"%"+q.search+"%"),ilike(r.reviewText,"%"+q.search+"%")) : undefined);
      const [data,[stats]]=await Promise.all([list(q,filter,true),db.select({
        total:count(),approved:sql`count(*) FILTER(WHERE status='approved')::int`,
        pending:sql`count(*) FILTER(WHERE status='pending')::int`,rejected:sql`count(*) FILTER(WHERE status='rejected')::int`,
        featured:sql`count(*) FILTER(WHERE show_on_home)::int`}).from(r).where(base)]);
      return {...data,stats};
    },
    async adminDetail(id) {
      const [row]=await db.select(adminFields).from(r).innerJoin(c,eq(c.id,r.courseId)).leftJoin(u,eq(u.id,r.userId)).where(eq(r.id,id));
      if (!row) throw missing();return row;
    },
    moderate:(id,admin,input)=>lockedAdmin(id,async(tx,current)=>{
      assertVersion(current,input.expectedUpdatedAt);
      const status=input.status;
      if(status==="approved" && !current.userId) throw new AppError("Cannot publish a deleted student's review.",409);
      return (await tx.update(r).set({status,showOnHome:status==="approved" && current.showOnHome,
        moderatedBy:admin,moderatedAt:new Date(),rejectionReason:status==="rejected" ? input.rejectionReason ?? null : null,
        updatedAt:updateTime(current)}).where(eq(r.id,id)).returning())[0];
    }),
    feature:(id,input)=>lockedAdmin(id,async(tx,current)=>{
      assertVersion(current,input.expectedUpdatedAt);
      if(input.showOnHome && (current.status!=="approved" || !current.userId)) throw new AppError("Approve the review before featuring it.",409);
      return (await tx.update(r).set({showOnHome:input.showOnHome,updatedAt:updateTime(current)}).where(eq(r.id,id)).returning())[0];
    }),
    adminRemove:(id,expectedUpdatedAt)=>lockedAdmin(id,async(tx,current)=>{
      assertVersion(current,expectedUpdatedAt);
      return (await tx.delete(r).where(eq(r.id,id)).returning({id:r.id}))[0];
    }),
  };
}
