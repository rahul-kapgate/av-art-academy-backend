import { getTableColumns, sql } from "drizzle-orm";

// Preserve the existing repository contract (snake_case keys and pg bigint strings).
// Dates use the schema's Date mapping; JSONB values remain JavaScript arrays/objects.
export const fields = (table, ...names) => {
  const columns = Object.values(getTableColumns(table));
  const selected = names.length
    ? names.map((name) => {
        const column = columns.find((candidate) => candidate.name === name);
        if (!column) throw new Error(`Unknown database column: ${name}`);
        return column;
      })
    : columns;

  return Object.fromEntries(selected.map((column) => [
    column.name,
    column.dataType === "bigint" ? sql`${column}::text` : column,
  ]));
};
