import { and, asc, count, desc, eq, ilike, or } from "drizzle-orm";
import { masterclasses, courseEnrollments } from "../../db/schema.js";

const m = masterclasses;
const listFields = {
  id: m.id, title: m.title, slug: m.slug, shortDescription: m.shortDescription,
  instructorName: m.instructorName, language: m.language, thumbnailUrl: m.thumbnailUrl,
  isFree: m.isFree, priceAmount: m.priceAmount, salePriceAmount: m.salePriceAmount,
  currency: m.currency, startsAt: m.startsAt, endsAt: m.endsAt,
  registrationClosesAt: m.registrationClosesAt, accessEndAt: m.accessEndAt, status: m.status,
  meetingProvider: m.meetingProvider, createdAt: m.createdAt, updatedAt: m.updatedAt,
};
export function createMasterclassRepository(db) {
  return {
    transaction: fn => db.transaction(fn),
    async list({ page, limit, status, search }) {
      const where = and(status ? eq(m.status, status) : undefined,
        search ? or(ilike(m.title, `%${search}%`), ilike(m.instructorName, `%${search}%`)) : undefined);
      const [total] = await db.select({ total: count() }).from(m).where(where);
      const rows = await db.select(listFields).from(m).where(where)
        .orderBy(asc(m.startsAt), desc(m.createdAt), asc(m.id)).limit(limit).offset((page - 1) * limit);
      return { rows, pagination: { page, limit, total: total.total, totalPages: Math.ceil(total.total / limit) } };
    },
    async byId(id, client = db, lock = false) {
      const query = client.select().from(m).where(eq(m.id, id));
      const [row] = await (lock ? query.for("update") : query);
      return row ?? null;
    },
    async insert(data) {
      const [row] = await db.insert(m).values(data).returning();
      return row;
    },
    async update(tx, id, data) {
      const [row] = await tx.update(m).set({ ...data, updatedAt: new Date() }).where(eq(m.id, id)).returning();
      return row;
    },
    async enrollmentCount(id, client = db) {
      const [row] = await client.select({ total: count() }).from(courseEnrollments)
        .where(eq(courseEnrollments.masterclassId, id));
      return row.total;
    },
  };
}
