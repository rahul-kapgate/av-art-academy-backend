import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.js",
  out: "./migrations",
  schemaFilter: ["public"],
  dbCredentials: { url: process.env.DATABASE_URL },
});
