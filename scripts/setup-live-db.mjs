// Brings an existing database without migration history up to date.
//
//   node scripts/setup-live-db.mjs           Practice run. Everything is undone at the end.
//   node scripts/setup-live-db.mjs --apply   Real run. Saved only if every step succeeds.
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import pg from "pg";

const apply = process.argv.includes("--apply");
const folder = fileURLToPath(new URL("../migrations", import.meta.url));
const json = async path => JSON.parse(await readFile(new URL(`../migrations/meta/${path}`, import.meta.url), "utf8"));
class Stop extends Error {}

if (!process.env.DATABASE_URL) { console.error("DATABASE_URL is not set."); process.exit(1); }
const { entries } = await json("_journal.json");
const migrations = readMigrationFiles({ migrationsFolder: folder });
const original = Object.values((await json("0000_snapshot.json")).tables);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
const rows = async (text, values) => (await client.query(text, values)).rows;
let step = "connecting";

try {
  try { console.log("Database host:", new URL(process.env.DATABASE_URL).hostname); } catch { /* Unusual URL format. */ }
  console.log(apply ? "Mode: REAL RUN" : "Mode: PRACTICE RUN (nothing will be saved)");
  await client.connect();
  await client.query("BEGIN");
  // Do not wait behind, or block, other database users for long.
  await client.query("SET LOCAL lock_timeout = '10s'");

  step = "checking existing tables";
  const [{ history }] = await rows("SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS history");
  if (history && (await rows("SELECT 1 FROM drizzle.__drizzle_migrations LIMIT 1")).length) {
    throw new Stop("Migration history already exists. Use npm run db:migrate instead.");
  }
  const columns = await rows("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema='public'");
  const has = (table, column) => columns.some(row => row.t === table && (!column || row.c === column));
  const missing = original.flatMap(table => has(table.name)
    ? Object.values(table.columns).filter(column => !has(table.name, column.name)).map(column => `${table.name}.${column.name}`)
    : [`${table.name} (whole table)`]);
  if (missing.length) throw new Stop(`Existing tables do not match the first migration. Missing: ${missing.join(", ")}`);

  // Only the original tables, optionally with migration 0002, are supported.
  const latest = Object.values((await json(`${String(entries.at(-1).idx).padStart(4, "0")}_snapshot.json`)).tables);
  const later = latest.flatMap(table => {
    const first = original.find(item => item.name === table.name);
    if (!first) return has(table.name) ? [table.name] : [];
    return Object.values(table.columns).filter(column => !first.columns[column.name] && has(table.name, column.name))
      .map(column => `${table.name}.${column.name}`);
  }).filter(name => name !== "courses.display_order");
  if (later.length) throw new Stop(`Some later changes already exist: ${later.join(", ")}`);
  const skip = new Set(has("courses", "display_order") ? [0, 2] : [0]);

  const names = new Set([
    ...(await rows("SELECT conname AS n FROM pg_constraint c JOIN pg_namespace s ON s.oid=c.connamespace WHERE s.nspname='public'")),
    ...(await rows("SELECT indexname AS n FROM pg_indexes WHERE schemaname='public'")),
  ].map(row => row.n));
  const notes = original.flatMap(table => [table.uniqueConstraints, table.checkConstraints, table.foreignKeys, table.indexes]
    .flatMap(group => Object.values(group ?? {})).filter(item => !names.has(item.name)).map(item => `${table.name}: ${item.name}`));

  const counts = async () => {
    const result = {};
    for (const table of original) result[table.name] = (await rows(`SELECT count(*)::int AS n FROM public."${table.name}"`))[0].n;
    return result;
  };
  const before = await counts();
  console.log("Existing rows:", Object.entries(before).map(([name, n]) => `${name} ${n}`).join(", "));
  if (notes.length) console.log("Note, names that differ from the project:", notes.join("; "));

  step = "creating migration history";
  await client.query('CREATE SCHEMA IF NOT EXISTS "drizzle"');
  await client.query('CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)');
  for (const [index, migration] of migrations.entries()) {
    const { tag } = entries[index];
    step = tag;
    if (!skip.has(index)) for (const statement of migration.sql) await client.query(statement);
    await client.query('INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)', [migration.hash, migration.folderMillis]);
    console.log(skip.has(index) ? "  already there " : "  ok            ", tag);
  }

  step = "final checks";
  const after = await counts();
  // Migration 0001 may add missing roles. No other row count may change.
  const changed = Object.keys(before).filter(name => name === "roles" ? after[name] < before[name] : after[name] !== before[name]);
  if (changed.length) throw new Stop(`Row counts changed unexpectedly: ${changed.join(", ")}`);

  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(apply ? "\nRESULT: DONE. The database is up to date."
    : "\nRESULT: PRACTICE RUN PASSED. Nothing was saved. To do it for real, add --apply");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(error instanceof Stop ? `\nRESULT: STOP. ${error.message}`
    : `\nRESULT: FAILED at "${step}": ${error.code ?? ""} ${error.message}`);
  console.error("Nothing was saved.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
