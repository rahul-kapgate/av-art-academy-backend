import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { env } from "./env.js";
import logger from "./logger.js";
import * as schema from "../db/schema.js";
import * as relations from "../db/relations.js";

const { Pool } = pg;

export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

const options = { schema: { ...schema, ...relations } };
export const db = drizzle({ client: pool, ...options });

pool.on("error", (error) => {
  logger.error("Unexpected PostgreSQL pool error:", error);
});

// Some auth flows intentionally commit an OTP attempt/revocation before throwing
// an API error. Keep explicit transaction boundaries on a single checked-out
// connection rather than rolling these committed changes back in a callback.
export const acquireTransactionClient = async () => {
  const connection = await pool.connect();
  const client = drizzle({ client: connection, ...options });
  let active = false;
  let failed = false;

  return Object.assign(client, {
    async begin() {
      try {
        await client.execute(sql`BEGIN`);
        active = true;
      } catch (error) {
        failed = true;
        throw error;
      }
    },
    async commit() {
      await client.execute(sql`COMMIT`);
      active = false;
    },
    async rollback() {
      if (!active) return;
      try {
        await client.execute(sql`ROLLBACK`);
        active = false;
      } catch (error) {
        failed = true;
        throw error;
      }
    },
    release() {
      // Do not return a connection with an unknown/open transaction to the pool.
      connection.release(active || failed);
    },
  });
};

export const connectDatabase = async () => {
  try {
    await db.execute(sql`SELECT 1`);
    logger.info("Supabase PostgreSQL connected successfully");
  } catch (error) {
    logger.error("Supabase PostgreSQL connection failed:", error);
    process.exit(1);
  }
};
