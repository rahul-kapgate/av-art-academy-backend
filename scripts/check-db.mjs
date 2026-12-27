// Read-only database check. It never changes data.
// Run from the backend folder: node scripts/check-db.mjs
import "dotenv/config";
import { readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set."); process.exit(1); }
const journal = JSON.parse(await readFile(new URL("../migrations/meta/_journal.json", import.meta.url), "utf8"));
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10000 });
try {
  try { console.log("Database host:", new URL(url).hostname); } catch { /* Unusual URL format. */ }
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const { rows: [state] } = await client.query(`SELECT
    to_regclass('public.users') IS NOT NULL AS users,
    to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS history,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='users' AND column_name='account_status') AS account_status`);
  let last = 0;
  if (state.history) {
    const { rows: [row] } = await client.query("SELECT coalesce(max(created_at),0)::text AS last FROM drizzle.__drizzle_migrations");
    last = Number(row.last);
  }
  // Drizzle applies every migration newer than the last one it recorded.
  const pending = journal.entries.filter(entry => entry.when > last);
  console.log("Users table:", state.users ? "yes" : "no");
  console.log("Migration history:", last ? "yes" : "no");
  console.log(`Migrations applied: ${journal.entries.length - pending.length} of ${journal.entries.length}`);
  if (state.users && !last) {
    console.log("\nRESULT: STOP. Tables exist but there is no migration history. Do not run db:migrate.");
    process.exitCode = 1;
  } else if (last && state.account_status !== pending.every(entry => !entry.tag.endsWith("_account_deletion"))) {
    console.log("\nRESULT: STOP. Migration history does not match the tables. Do not run db:migrate.");
    process.exitCode = 1;
  } else if (pending.length) {
    console.log("Pending:", pending.map(entry => entry.tag).join(", "));
    console.log("\nRESULT: SAFE TO MIGRATE. Take a backup, then run: npm run db:migrate");
  } else {
    console.log("\nRESULT: UP TO DATE. No migration is needed.");
  }
} catch (error) {
  console.error("\nRESULT: Could not check the database:", error.code ?? "", error.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
