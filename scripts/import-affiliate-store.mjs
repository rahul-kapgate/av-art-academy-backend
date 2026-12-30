// Node 24+. Source JSON is exported from old DB with the query in docs/affiliate-store-import.md.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { inArray } from "drizzle-orm";
import { affiliateProductCategories as categories, affiliateProducts as products } from "../src/db/schema.js";
import { createCategory, createProduct, parse, uuid, validateProductImage } from "../src/modules/store/store.validation.js";

const args = process.argv.slice(2);
const modes = ["--dry-run", "--check", "--apply"].filter(arg => args.includes(arg));
if (modes.length !== 1 || args.some(arg => !modes.includes(arg) && !/^--(source|images|image-origin)=.+$/.test(arg))) {
  console.error("Usage: node --env-file=.env scripts/import-affiliate-store.mjs --dry-run|--check|--apply --source=legacy-store.json [--images=folder | --image-origin=https://old-image-host]");
  process.exit(1);
}
const option = name => args.find(arg => arg.startsWith("--" + name + "="))?.slice(name.length + 3);
const mode = modes[0], sourceFile = option("source"), folder = option("images"), originOption = option("image-origin");
if (!sourceFile || (folder && originOption)) throw new Error("Provide --source and choose only one image source.");
let origin;
if (originOption) {
  const url = new URL(originOption);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || url.pathname !== "/") throw new Error("Use an explicit HTTPS image origin with no path.");
  origin = url.origin;
}
const MAX_LEGACY_BYTES = 5 * 1024 * 1024;
const date = value => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new Error("Invalid source timestamp.");
  return new Date(value);
};
const clickCount = value => {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error("Export click_count as text to preserve precision.");
  if (!/^\d+$/.test(String(value)) || BigInt(value) > 9223372036854775807n) throw new Error("Invalid source click count.");
  return BigInt(value);
};
function boolean(value) {
  return z.boolean().parse(value);
}
const source = JSON.parse(await readFile(sourceFile, "utf8"));
if (!Array.isArray(source.categories) || !Array.isArray(source.products)) throw new Error("Expected categories and products arrays.");
const categoryRows = source.categories.map(row => ({
  id: parse(uuid, row.id),
  ...parse(createCategory, { name: row.name, slug: row.slug, sortOrder: row.sort_order, isActive: boolean(row.is_active) }),
  createdAt: date(row.created_at), updatedAt: date(row.updated_at),
}));
const productRows = source.products.map(row => ({
  id: parse(uuid, row.id),
  ...parse(createProduct, { name: row.name, description: row.description ?? "", categoryId: row.category_id,
    affiliateUrl: row.affiliate_url, platform: row.platform, isFeatured: boolean(row.is_featured), sortOrder: row.sort_order }),
  isActive: boolean(row.is_active), clickCount: clickCount(row.click_count), createdAt: date(row.created_at), updatedAt: date(row.updated_at),
  legacyImage: row.image_url,
}));
const unique = (rows, key) => {
  if (new Set(rows.map(row => row[key])).size !== rows.length) throw new Error("Duplicate source " + key);
};
unique(categoryRows, "id"); unique(categoryRows, "slug"); unique(productRows, "id");
const sourceIds = new Set(categoryRows.map(c => c.id));
for (const p of productRows) {
  if (!sourceIds.has(p.categoryId)) throw new Error("Missing source category for product " + p.id);
  if (typeof p.legacyImage !== "string" || !p.legacyImage) throw new Error("Missing source image for product " + p.id);
  if (origin) {
    const url = new URL(p.legacyImage);
    if (url.origin !== origin || url.username || url.password || url.hash) throw new Error("Image outside approved legacy origin: " + p.id);
  }
}
console.log("Source categories:", categoryRows.length, "Products:", productRows.length);
console.log("Active:", productRows.filter(p=>p.isActive).length, "Featured:", productRows.filter(p=>p.isFeatured).length,
  "Clicks:", productRows.reduce((n,p)=>n+p.clickCount,0n).toString());
if (mode === "--dry-run") {
  console.log("DRY RUN PASSED. No database, network or storage changes.");
  process.exit(0);
}
if (mode === "--apply" && productRows.length && !folder && !origin) throw new Error("Apply requires --images or --image-origin for source product images.");
// No app bootstrap or storage client for dry-run. Only the target DB is connected in check.
import "dotenv/config";
const { db, pool } = await import("../src/config/database.js");
const categoryKeys = ["name","slug","isActive","sortOrder"];
const productKeys = ["name","description","categoryId","affiliateUrl","platform","isFeatured","sortOrder","isActive"];
const same = (expected, actual, keys) => keys.every(key => expected[key] === actual[key]);
let imported = 0;
async function sourceBytes(row) {
  if (folder) {
    const candidates = [".webp",".png",".jpg",".jpeg"];
    for (const ext of candidates) {
      const filename = path.join(folder, row.id + ext);
      try {
        const info = await stat(filename);
        if (!info.isFile() || info.size > MAX_LEGACY_BYTES || !info.size) throw new Error("Invalid or oversized image " + row.id);
        return await readFile(filename);
      } catch (e) { if (e.code !== "ENOENT") throw e; }
    }
    throw new Error("No local image for " + row.id);
  }
  if (!origin || new URL(row.legacyImage).origin !== origin) throw new Error("Image origin missing or changed.");
  // Only user-approved legacy image origin; never fetch affiliate destinations.
  const response = await fetch(row.legacyImage, { redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error("Legacy image unavailable " + row.id); }
  const chunks = []; let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_LEGACY_BYTES) throw new Error("Legacy image exceeds 5 MB " + row.id);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
async function squareWebp(row) {
  const bytes = await sourceBytes(row);
  const metadata = await sharp(bytes, {limitInputPixels: 20_000_000, failOn:"warning"}).metadata();
  if (!["jpeg","png","webp"].includes(metadata.format) || (metadata.pages ?? 1) !== 1) throw new Error("Unsupported legacy image " + row.id);
  // Preserve the artwork/product without cropping. The square canvas is padded white.
  const result = await sharp(bytes, {limitInputPixels:20_000_000,failOn:"warning"}).rotate()
    .resize(800,800,{fit:"contain",background:"#ffffff"}).webp({quality:88}).toBuffer();
  await validateProductImage(result, "image/webp");
  return result;
}
try {
  const existingCategories = await db.select().from(categories);
  const existingById = new Map(existingCategories.map(row => [row.id,row]));
  const existingBySlug = new Map(existingCategories.map(row => [row.slug,row]));
  const currentProducts = productRows.length ? await db.select().from(products).where(inArray(products.id, productRows.map(p=>p.id))) : [];
  const existingProducts = new Map(currentProducts.map(row=>[row.id,row]));
  const conflicts = [];
  for (const row of categoryRows) {
    const id = existingById.get(row.id), slug = existingBySlug.get(row.slug);
    if (id && !same(row,id,categoryKeys) || slug && slug.id !== row.id) conflicts.push("Category " + row.id);
  }
  for (const row of productRows) {
    const current = existingProducts.get(row.id);
    if (current && (!same(row,current,productKeys) || !current.imageUrl || !current.imagekitFileId || current.clickCount < row.clickCount)) conflicts.push("Product " + row.id);
  }
  console.log("Matching categories:", categoryRows.filter(row=>existingById.has(row.id)).length, "Matching products:", existingProducts.size, "Conflicts:", conflicts.length);
  if (conflicts.length) throw new Error("Resolve conflicts before applying: " + conflicts.join(", "));
  if (mode === "--check") { console.log("CHECK COMPLETE. Nothing changed."); }
  else {
    const { uploadProductImage } = await import("../src/modules/store/store-image.service.js");
    for (const row of categoryRows) if (!existingById.has(row.id)) await db.insert(categories).values(row);
    for (const row of productRows) {
      if (existingProducts.has(row.id)) continue;
      // Upload, then insert one completed row. Existing matching rows are never overwritten.
      const image = await uploadProductImage(row.id, await squareWebp(row));
      const { legacyImage, ...input } = row;
      await db.insert(products).values({...input,...image,createdBy:null});
      imported++;
      console.log("Imported product:", row.id, "(" + imported + " new)");
    }
    console.log("IMPORT COMPLETE. Imported:", imported, "Previously ready:", existingProducts.size);
  }
} catch (error) {
  console.error("IMPORT STOPPED:", error.message, "New products completed:", imported);
  console.error("Review the error, then rerun --check before --apply. No source records or prior images were deleted.");
  process.exitCode = 1;
} finally { await pool.end(); }
