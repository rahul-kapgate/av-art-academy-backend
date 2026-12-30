import {eq,and,inArray} from "drizzle-orm";
import {courseEnrollments as e} from "../../db/schema.js";
import AppError from "../../utils/AppError.js";
import { createMasterclassRepository } from "./masterclass.repository.js";
import { makeSlug, validateConfiguration, validatePublish, sessionState } from "./masterclass.validation.js";

const missing = () => new AppError("Masterclass not found.", 404);
const conflict = message => new AppError(message, 409);
function required(row) { if (!row) throw missing(); return row; }
const pgCode = error => error?.cause?.code ?? error?.code;
async function withConflict(fn) {
  try { return await fn(); }
  catch (error) {
    if (pgCode(error) === "23505") throw conflict("This masterclass slug already exists. Choose another slug.");
    throw error;
  }
}
function serialize(row, now) {
  // Prices follow the existing course API convention: decimal strings in rupees.
  return { ...row, priceAmount: row.priceAmount.toString(), salePriceAmount: row.salePriceAmount?.toString() ?? null,
    currency: row.currency.trim(), sessionState: sessionState(row, now),
    registrationOpen: row.status === "published" && now < row.registrationClosesAt };
}
const scheduleKeys = ["startsAt", "endsAt", "registrationClosesAt", "accessEndAt"];
export function createMasterclassService(db, uploadImage, clock = () => new Date()) {
  const repo = createMasterclassRepository(db);
  const locked = (id, fn) => withConflict(() => repo.transaction(async tx => fn(tx, required(await repo.byId(id, tx, true)))));
  const view = row => serialize(row, clock());
  return {
    async list(query) {
      const { rows, pagination } = await repo.list(query);
      const now = clock();
      return { masterclasses: rows.map(row => serialize(row, now)), pagination };
    },
    async detail(id) {
      const row = required(await repo.byId(id));
      return { ...view(row), enrollmentCount: await repo.enrollmentCount(id) };
    },
    create(input, adminId) {
      return withConflict(async () => {
        const data = { ...input, slug: input.slug ?? makeSlug(input.title),
          registrationClosesAt: input.registrationClosesAt ?? input.startsAt, createdBy: adminId };
        validateConfiguration(data);
        return view(await repo.insert(data));
      });
    },
    update(id, input) {
      return locked(id, async (tx, row) => {
        if (row.status === "cancelled" || row.status === "archived") throw conflict("Cancelled or archived masterclasses cannot be edited.");
        if (row.publishedAt && input.slug !== undefined && input.slug !== row.slug) throw conflict("The slug cannot change after publication.");
        // Never silently change an existing student's booked session or access expiry.
        // A rescheduling workflow can be added later with notifications.
        if (scheduleKeys.some(key => key in input &&
          (input[key]?.getTime() ?? null) !== (row[key]?.getTime() ?? null)) && await repo.enrollmentCount(id, tx)) {
          throw conflict("This masterclass has enrollments. Its schedule and access expiry cannot be changed.");
        }
        const merged = { ...row, ...input };
        validateConfiguration(merged);
        if (row.status === "published") validatePublish(merged);
        return view(await repo.update(tx, id, input));
      });
    },
    publish(id) {
      return locked(id, async (tx, row) => {
        if (row.status === "published") return view(row);
        if (row.status !== "draft") throw conflict("Only a draft masterclass can be published.");
        validatePublish(row);
        const now = clock();
        if (now >= row.registrationClosesAt) throw conflict("Registration deadline has already passed.");
        return view(await repo.update(tx, id, { status: "published", publishedAt: now }));
      });
    },
    cancel(id) {
      return locked(id, async (tx, row) => {
        if (row.status === "cancelled") return view(row);
        const now = clock();
        if (row.status !== "published" || now >= row.endsAt) throw conflict("Only an upcoming or live published masterclass can be cancelled.");
        // Same transaction as the status transition. Payments remain for reconciliation/refunds.
        await tx.update(e).set({status:"revoked",revokedAt:now,updatedAt:now,revocationReason:"Masterclass cancelled"})
          .where(and(eq(e.masterclassId,id),inArray(e.status,["active","pending"])));
        return view(await repo.update(tx, id, { status: "cancelled", cancelledAt: now }));
      });
    },
    archive(id) {
      return locked(id, async (tx, row) => {
        if (row.status === "archived") return view(row);
        if (row.status === "published" && clock() < row.endsAt) throw conflict("Cancel an upcoming or live masterclass before archiving it.");
        if (await repo.enrollmentCount(id, tx)) throw conflict("This masterclass has enrollments. Archive only when the access policy is supported.");
        return view(await repo.update(tx, id, { status: "archived", archivedAt: clock() }));
      });
    },
    async image(id, kind, bytes, mimeType) {
      const row = required(await repo.byId(id));
      if (["cancelled", "archived"].includes(row.status)) throw conflict("Cancelled or archived masterclasses cannot be edited.");
      const image = await uploadImage({ id, kind, bytes, mimeType });
      // Retain previous unique assets: production and local DBs can share ImageKit.
      return locked(id, async (tx, current) => {
        if (["cancelled", "archived"].includes(current.status)) throw conflict("Masterclass is no longer editable.");
        return view(await repo.update(tx, id, {
          [kind + "Url"]: image.url, [kind + "Path"]: image.filePath, [kind + "FileId"]: image.fileId,
        }));
      });
    },
  };
}
