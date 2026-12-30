import { and, count, desc, asc, eq, ilike, or, sql } from "drizzle-orm";
import { affiliateProducts as p, affiliateProductCategories as c } from "../../db/schema.js";
import AppError from "../../utils/AppError.js";
import { validAffiliateUrl } from "./store.validation.js";

const required = (row, name) => {
  if (!row) throw new AppError(name + " not found.", 404);
  return row;
};
async function conflict(fn) {
  try { return await fn(); }
  catch (error) {
    const code = error?.cause?.code ?? error?.code;
    if (code === "23505") throw new AppError("Category slug already exists.", 409);
    if (code === "23503" || code === "23001") throw new AppError("Category is in use or unavailable.", 409);
    throw error;
  }
}
const publicFields = { id: p.id, name: p.name, description: p.description, platform: p.platform,
  categoryId: p.categoryId, categoryName: c.name, categorySlug: c.slug, imageUrl: p.imageUrl, isFeatured: p.isFeatured };
const adminFields = { ...publicFields, affiliateUrl: p.affiliateUrl, imagekitFileId: p.imagekitFileId,
  isActive: p.isActive, categoryActive: c.isActive, sortOrder: p.sortOrder,
  clickCount: sql`${p.clickCount}::text`, createdBy: p.createdBy, createdAt: p.createdAt, updatedAt: p.updatedAt };
const published = and(eq(p.isActive, true), eq(c.isActive, true));
const publicCategoryFields = { id: c.id, name: c.name, slug: c.slug, sortOrder: c.sortOrder };
const productRow = row => ({ ...row, clickCount: String(row.clickCount) });
const rawRow = async (db, id, lock = false) => {
  const query = db.select().from(p).where(eq(p.id, id));
  const [row] = await (lock ? query.for("update") : query);
  return required(row, "Product");
};
const categoryRow = async (db, id) => required((await db.select().from(c).where(eq(c.id, id)))[0], "Category");

export function createStoreService(db, uploadImage) {
  const locked = (id, fn) => conflict(() => db.transaction(async tx => fn(tx, await rawRow(tx, id, true))));
  return {
    categories: (publicOnly = false) => publicOnly
      ? db.select(publicCategoryFields).from(c).where(eq(c.isActive, true)).orderBy(asc(c.sortOrder), asc(c.name), asc(c.id))
      : db.select().from(c).orderBy(asc(c.sortOrder), asc(c.name), asc(c.id)),
    createCategory: input => conflict(async () => (await db.insert(c).values(input).returning())[0]),
    updateCategory: (id, input) => conflict(async () => required((await db.update(c).set({ ...input, updatedAt: new Date() }).where(eq(c.id, id)).returning())[0], "Category")),
    deleteCategory: id => conflict(async () => required((await db.delete(c).where(eq(c.id, id)).returning({ id: c.id }))[0], "Category")),
    async list(input, publicOnly = false) {
      const filter = and(publicOnly ? published : undefined, input.category ? eq(c.slug, input.category) : undefined,
        input.featured === undefined ? undefined : eq(p.isFeatured, input.featured),
        input.status ? eq(p.isActive, input.status === "active") : undefined,
        input.search ? or(ilike(p.name, "%" + input.search + "%"), ilike(p.description, "%" + input.search + "%"), ilike(p.platform, "%" + input.search + "%")) : undefined);
      const [rows, [{ total }]] = await Promise.all([
        db.select(publicOnly ? publicFields : adminFields).from(p).innerJoin(c, eq(c.id, p.categoryId)).where(filter)
          .orderBy(desc(p.isFeatured), asc(p.sortOrder), desc(p.createdAt), asc(p.id)).limit(input.limit).offset((input.page - 1) * input.limit),
        db.select({ total: count() }).from(p).innerJoin(c, eq(c.id, p.categoryId)).where(filter),
      ]);
      return { products: rows, pagination: { page: input.page, limit: input.limit, total, totalPages: Math.ceil(total / input.limit) } };
    },
    async detail(id, publicOnly = false) {
      return required((await db.select(publicOnly ? publicFields : adminFields).from(p).innerJoin(c, eq(c.id, p.categoryId))
        .where(and(eq(p.id, id), publicOnly ? published : undefined)))[0], "Product");
    },
    create: (input, admin) => conflict(async () => {
      await categoryRow(db, input.categoryId);
      return productRow((await db.insert(p).values({ ...input, createdBy: admin, isActive: false }).returning())[0]);
    }),
    update: (id, input) => locked(id, async (tx, current) => {
      const next = { ...current, ...input };
      const category = await categoryRow(tx, next.categoryId);
      if (next.isActive && (!next.imageUrl || !category.isActive)) throw new AppError("Upload a product image and select an active category before publishing.", 409);
      return productRow((await tx.update(p).set({ ...input, updatedAt: new Date() }).where(eq(p.id, id)).returning())[0]);
    }),
    async image(id, bytes) {
      const before = await rawRow(db, id);
      const image = await uploadImage(id, bytes);
      return locked(id, async (tx, current) => {
        if (current.imagekitFileId !== before.imagekitFileId) throw new AppError("Image changed during upload. Refresh and try again.", 409);
        return productRow((await tx.update(p).set({ ...image, updatedAt: new Date() }).where(eq(p.id, id)).returning())[0]);
      });
    },
    async click(id) {
      // Single SQL statement. Only active products in active categories can be opened.
      const result = await db.execute(sql`UPDATE affiliate_products AS product SET click_count = product.click_count + 1
        FROM affiliate_product_categories AS category
        WHERE product.id = ${id} AND product.category_id = category.id AND product.is_active AND category.is_active
        RETURNING product.affiliate_url AS "affiliateUrl"`);
      const row = required(result.rows[0], "Product");
      if (!validAffiliateUrl(row.affiliateUrl)) throw new AppError("Product link unavailable.", 409);
      return row;
    },
    async analytics() {
      const result = await db.execute(sql`SELECT count(*)::int AS "totalProducts",
        count(*) FILTER (WHERE p.is_active AND c.is_active)::int AS "activeProducts",
        count(*) FILTER (WHERE p.is_active AND c.is_active AND p.is_featured)::int AS "featuredProducts",
        coalesce(sum(p.click_count),0)::text AS "totalClicks"
        FROM affiliate_products p JOIN affiliate_product_categories c ON c.id=p.category_id`);
      return result.rows[0];
    },
  };
}
