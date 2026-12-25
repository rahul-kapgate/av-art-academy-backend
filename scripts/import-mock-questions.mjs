// One-time V2 data import. Defaults to a dry run; never writes without --apply.
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { questionCreate, parseImage, IMAGE_LIMIT } from "../src/modules/mock-test/question-bank/question-bank.validation.js";

const BANK_ID = "b15cba36-a1eb-4bc8-80d3-01af2c92d298";
const BANK_NAME = "MAH AAC CET - Complete Entrance Exam Preparation";
const SOURCE_PREFIX = "https://jofgujxmsxubscczjimz.supabase.co/storage/v1/object/public/artisticvicky-assets/mock-test-images/1/";
const DATA = new URL("./data/mah-aac-cet-questions.json", import.meta.url);
const flags = process.argv.slice(2);
const apply = flags.includes("--apply");
const check = flags.includes("--check");
const localOption = flags.find(flag => flag.startsWith("--images-dir="));
const localDir = localOption ? resolve(localOption.slice("--images-dir=".length)) : null;

const hash = text => createHash("sha256").update(
  text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
).digest("hex");

function stableId(legacyId) {
  const bytes = createHash("sha1").update(Buffer.from(BANK_ID.replace(/-/g, ""), "hex"))
    .update(`legacy-mock-question:${legacyId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

function sourceFileName(url) {
  if (!url.startsWith(SOURCE_PREFIX)) throw new Error("Unexpected old image URL");
  const name = url.slice(SOURCE_PREFIX.length);
  if (!/^[a-zA-Z0-9_-]+\.(jpe?g|png|webp)$/i.test(name)) throw new Error("Unexpected old image filename");
  return name;
}

export async function loadRows() {
  const raw = JSON.parse(await readFile(DATA, "utf8"));
  if (!Array.isArray(raw) || raw.length !== 599) throw new Error("Expected exactly 599 exported questions");
  const ids = new Set(), hashes = new Set();
  const rows = raw.map(row => {
    if (!Number.isSafeInteger(row.legacyId) || row.legacyId < 1 ||
        row.id !== stableId(row.legacyId) || ids.has(row.id)) {
      throw new Error("Invalid or repeated legacy question ID");
    }
    const parsed = questionCreate.safeParse({
      questionText: row.questionText, options: row.options,
      difficulty: row.difficulty, correctOptionId: row.correctOptionId,
    });
    if (!parsed.success) throw new Error(`Invalid question ${row.legacyId}: ${parsed.error.issues[0].message}`);
    const questionHash = hash(row.questionText);
    if (hashes.has(questionHash)) throw new Error(`Duplicate question ${row.legacyId}`);
    if (!Number.isFinite(Date.parse(row.createdAt))) throw new Error(`Invalid date for ${row.legacyId}`);
    if (row.imageUrl !== null) sourceFileName(row.imageUrl);
    ids.add(row.id);
    hashes.add(questionHash);
    // Preserve the original text, including whitespace, after validation.
    return { ...row, questionHash };
  });
  const count = rows.filter(row => row.imageUrl).length;
  if (count !== 53) throw new Error("Expected exactly 53 source images");
  return rows;
}

function showSource(rows) {
  console.log("Target bank:", BANK_ID, BANK_NAME);
  console.log("Questions:", rows.length);
  console.log("With images:", rows.filter(row => row.imageUrl).length);
  console.log("Difficulty:", Object.fromEntries(["easy","medium","hard"].map(
    difficulty => [difficulty, rows.filter(row => row.difficulty === difficulty).length]
  )));
}

function matches(row, source) {
  return row.id === source.id && row.bankId === BANK_ID &&
    row.questionHash === source.questionHash &&
    row.questionText === source.questionText &&
    row.difficulty === source.difficulty &&
    row.correctOptionId === source.correctOptionId &&
    Array.isArray(row.options) && row.options.length === source.options.length &&
    row.options.every((option, index) => option.id === source.options[index].id &&
      option.text === source.options[index].text);
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function boundedDownload(url) {
  const response = await fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { Accept: "image/jpeg,image/png,image/webp" },
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`Image download HTTP ${response.status}`);
  }
  if (Number(response.headers.get("content-length")) > IMAGE_LIMIT) {
    await response.body.cancel();
    throw new Error("Image exceeds 5 MiB");
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > IMAGE_LIMIT) throw new Error("Image exceeds 5 MiB");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function detectMimeType(bytes) {
  if (
    bytes.subarray(0, 3).equals(
      Buffer.from([255, 216, 255])
    )
  ) {
    return "image/jpeg";
  }

  if (
    bytes.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    )
  ) {
    return "image/png";
  }

  if (
    bytes.subarray(0, 4).toString() === "RIFF" &&
    bytes.subarray(8, 12).toString() === "WEBP"
  ) {
    return "image/webp";
  }

  throw new Error("Unsupported image format");
}

async function getOldImage(url) {
  const name = sourceFileName(url);
  let bytes;
  if (localDir) {
    const path = resolve(localDir, name);
    const info = await stat(path);
    if (!info.isFile() || info.size > IMAGE_LIMIT) throw new Error("Invalid local image or exceeds 5 MiB");
    bytes = await readFile(path);
  } else {
    bytes = await boundedDownload(url);
  }
  const mimeType = detectMimeType(bytes);

const extension = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
}[mimeType];

const fileName = name.replace(/\.[^.]+$/, `.${extension}`);

return parseImage(bytes, mimeType, fileName);
}

async function verifyDelivery(service, id) {
  // Validate the signed URL works before making an image-based draft public.
  const { url } = await service.imageAccess(BANK_ID, id);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        redirect: "error", signal: AbortSignal.timeout(15000),
        headers: { Accept: "image/jpeg,image/png,image/webp" },
      });
      const valid = response.ok && response.headers.get("content-type")?.startsWith("image/");
      await response.body?.cancel();
      if (valid) return;
    } catch {
      // A newly uploaded CDN file may take a moment to become readable.
    }
    if (attempt < 3) await delay(2000 * attempt);
  }
  throw new Error("Signed ImageKit delivery verification failed; retry the import");
}

function safeError(error) {
  // Never print provider errors, signed URLs, database connection strings, or SQL parameters.
  if (error?.code === "ENOENT") return "Source image missing in local folder";
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return "Image request timed out";
  if (/^(Image download HTTP \d+|Image exceeds 5 MiB|Invalid local image or exceeds 5 MiB|Signed ImageKit delivery verification failed; retry the import|Unsupported file or content does not match its type\.|Choose a JPEG, PNG or WebP image up to 5 MB\.|File storage operation failed\. Please try again\.)$/.test(error?.message ?? "")) return error.message;
  return "Operation failed; check database/storage configuration and retry";
}

export async function run() {
  if (flags.some(flag => !["--apply","--dry-run","--check"].includes(flag) && !flag.startsWith("--images-dir=")) ||
      [apply, check, flags.includes("--dry-run")].filter(Boolean).length > 1 ||
      (localOption && !localOption.slice("--images-dir=".length))) {
    throw new Error("Usage: node scripts/import-mock-questions.mjs [--dry-run|--check|--apply] [--images-dir=folder]");
  }
  const rows = await loadRows();
  showSource(rows);
  if (!apply && !check) {
    console.log("DRY RUN PASSED. No database, network or storage changes were made.");
    return;
  }

  const { db, pool } = await import("../src/config/database.js");
  try {
    const { mockQuestionBanks: banks, mockQuestions: questions } = await import("../src/db/schema.js");
    const readBank = async client => {
      const [bank] = await client.select().from(banks).where(eq(banks.id, BANK_ID));
      if (!bank || bank.name !== BANK_NAME || bank.status !== "active") {
        throw new Error("Target bank is missing, renamed or archived. Check DATABASE_URL and bank before importing.");
      }
      return bank;
    };
    await readBank(db);
    const all = () => db.select().from(questions).where(eq(questions.bankId, BANK_ID));
    const existing = await all();
    const existingByHash = new Map(existing.map(row => [row.questionHash, row]));
    const existingById = new Map(existing.map(row => [row.id, row]));
    const conflicts = rows.filter(row => {
      const found = existingById.get(row.id) ?? existingByHash.get(row.questionHash);
      return found && !matches(found, row);
    });
    console.log("Target database check passed. Existing bank questions:", existing.length);
    console.log("Matching imports:", rows.filter(row => existingById.has(row.id) && matches(existingById.get(row.id), row)).length);
    console.log("Conflicts:", conflicts.length);
    if (conflicts.length) console.log("Conflicting legacy IDs:", conflicts.map(row => row.legacyId).join(", "));
    if (check) {
      console.log("CHECK COMPLETE. Nothing was changed.");
      if (conflicts.length) process.exitCode = 1;
      return;
    }

    const service = await import("../src/modules/mock-test/question-bank/question-bank.service.js");
    // Preflight account/configuration before writing any rows.
    const endpoint = new URL(process.env.IMAGEKIT_URL_ENDPOINT);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error("Invalid ImageKit URL endpoint");
    }

    const pending = rows.filter(row => !existingById.has(row.id) && !existingByHash.has(row.questionHash));
    let inserted = 0;
    // Insert text and image drafts in batches. A deterministic UUID and the
    // existing bank/hash constraint make repeat runs safe.
    for (let offset = 0; offset < pending.length; offset += 50) {
      const batch = pending.slice(offset, offset + 50);
      const saved = await db.transaction(async tx => {
        const [bank] = await tx.select().from(banks).where(eq(banks.id, BANK_ID)).for("update");
        if (!bank || bank.status !== "active" || bank.name !== BANK_NAME) throw new Error("Target bank changed during import");
        return tx.insert(questions).values(batch.map(row => ({
          id: row.id, bankId: BANK_ID, questionHash: row.questionHash,
          questionText: row.questionText, options: row.options,
          correctOptionId: row.correctOptionId, difficulty: row.difficulty,
          status: row.imageUrl ? "draft" : "published",
          createdAt: sql`${row.createdAt}::timestamptz`,
        }))).onConflictDoNothing().returning({id: questions.id});
      });
      inserted += saved.length;
    }
    console.log("New database rows inserted:", inserted);

    const current = new Map((await all()).map(row => [row.id, row]));
    const failed = [];
    let alreadyReady = 0, newImages = 0, finishedDrafts = 0, ready = 0;
    for (const source of rows) {
      const row = current.get(source.id);
      if (!row || !matches(row, source)) {
        failed.push({ legacyId: source.legacyId, reason: "Existing question conflict; left unchanged" });
        continue;
      }
      if (!source.imageUrl) {
        if (row.status === "published") ready++;
        else failed.push({ legacyId: source.legacyId, reason: "Existing status was manually changed; left unchanged" });
        continue;
      }
      if (row.status === "published" && row.storageProvider === "imagekit" && row.imagekitFileId) {
        // Already completed; do not re-upload or change it.
        alreadyReady++;
        ready++;
        continue;
      }
      if (row.status !== "draft" || (row.objectKey && row.storageProvider !== "imagekit")) {
        failed.push({ legacyId: source.legacyId, reason: "Existing image/status was manually changed; left unchanged" });
        continue;
      }
      try {
        if (!row.objectKey) {
          const file = await getOldImage(source.imageUrl);
          await service.uploadImage(BANK_ID, row.id, file);
          newImages++;
        }
        await verifyDelivery(service, row.id);
        await service.updateQuestion(BANK_ID, row.id, { status: "published" });
        finishedDrafts++;
        ready++;
        console.log(`Image question ${source.legacyId}: ready (${ready}/${rows.length})`);
      } catch (error) {
        const reason = safeError(error);
        failed.push({ legacyId: source.legacyId, reason });
        console.log(`Image question ${source.legacyId}: ${reason} (kept draft)`);
      }
    }

    console.log(JSON.stringify({ total: rows.length, inserted, newImages, finishedDrafts, alreadyReady, ready, failed }, null, 2));
    if (failed.length) {
      console.log("IMPORT INCOMPLETE. Review the reported IDs and rerun --apply after fixing failures. Existing completed rows are not duplicated.");
      process.exitCode = 1;
    } else {
      console.log("IMPORT COMPLETE. All 599 questions are published in the target bank.");
    }
  } finally {
    await pool.end();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await run(); }
  catch (error) {
    const safe = /^(Usage:|Expected exactly|Invalid question|Invalid or repeated legacy|Duplicate question|Invalid date|Unexpected old image|Target bank|Invalid ImageKit URL endpoint)/.test(error?.message ?? "");
    console.error(safe ? error.message : "Import stopped. Check database configuration, migration 0007 and ImageKit credentials, then retry.");
    process.exitCode = 1;
  }
}
