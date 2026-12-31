import { asc, eq, inArray, sql } from "drizzle-orm";
import slugify from "slugify";
import { randomUUID } from "node:crypto";
import { db } from "../../config/database.js";
import { resourceCategories, resources } from "../../db/schema.js";
import AppError from "../../utils/AppError.js";

const missing = () => new AppError("Resource category not found.",404);
const inactive = () => new AppError("Choose an active resource category.",409);
const conflict = error => {
  if (error.code === "23505" || error.cause?.code === "23505") {
    throw new AppError("A category with this name or slug already exists.",409);
  }
  throw error;
};
export const listCategories = () => db.select({
  id:resourceCategories.id,name:resourceCategories.name,slug:resourceCategories.slug,
  displayOrder:resourceCategories.displayOrder,isActive:resourceCategories.isActive,
  createdAt:resourceCategories.createdAt,updatedAt:resourceCategories.updatedAt,
  resourceCount:sql`(select count(*)::integer from resources r where r.category_id = "resource_categories"."id")`.mapWith(Number),
}).from(resourceCategories).orderBy(asc(resourceCategories.displayOrder),asc(resourceCategories.name),asc(resourceCategories.id));

export async function createCategory(input) {
  // Stable slug, including names that cannot be transliterated to ASCII.
  const slug = slugify(input.name,{lower:true,strict:true,trim:true}).replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,100).replace(/-+$/,"") || "category-"+randomUUID();
  try {
    const [row] = await db.insert(resourceCategories).values({...input,slug}).returning();
    return row;
  } catch (error) { conflict(error); }
}
export async function updateCategory(id,input) {
  try {
    const [row] = await db.update(resourceCategories).set({...input,updatedAt:new Date()}).where(eq(resourceCategories.id,id)).returning();
    if (!row) throw missing();
    return row;
  } catch (error) { conflict(error); }
}
// All assignment writers take the category lock before locking resources.
export async function lockCategory(tx,id) {
  if (id == null) return null;
  const [row] = await tx.select().from(resourceCategories).where(eq(resourceCategories.id,id)).for("share");
  if (!row) throw missing();
  return row;
}
export function requireActiveCategory(row) {
  if (row && !row.isActive) throw inactive();
}
export async function bulkAssign({ categoryId, resourceIds }) {
  return db.transaction(async tx => {
    requireActiveCategory(await lockCategory(tx,categoryId));
    const rows = await tx.select({id:resources.id}).from(resources).where(inArray(resources.id,resourceIds))
      .orderBy(asc(resources.id)).for("update");
    if (rows.length !== resourceIds.length) throw new AppError("One or more resources were not found.",404);
    await tx.update(resources).set({categoryId,updatedAt:new Date()}).where(inArray(resources.id,resourceIds));
    return {updated:rows.length};
  });
}
