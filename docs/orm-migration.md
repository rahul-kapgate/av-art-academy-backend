# Drizzle ORM integration

This patch is based on the original pre-Drizzle backend. Apply it once, not on top of the earlier partial patch.

## Install and run

1. `npm ci` (uses the committed lockfile).
2. Keep the existing `.env` and PostgreSQL connection string.
3. `npm ci --prefix tests/orm-harness`, then `npm run test:orm` runs isolated PostgreSQL-compatible integration tests using in-memory PGlite and a loopback socket. Test-only dependencies are isolated from the application package and production Docker install. It overrides DATABASE_URL inside the test process; no live database or real credentials are needed.
4. `npm test -- --runInBand` runs the existing test suite with the usual test environment variables.
5. `npm run dev`, then verify API responses against the application's development database.

## Architecture

- `src/db/schema.js`: eight tables from the supplied schema, including foreign keys and constraints.
- `src/db/relations.js`: ORM relations; the unique course_details.course_id FK represents a one-to-one relation.
- `src/db/fields.js`: select/returning projections retaining existing snake_case repository keys and PostgreSQL bigint strings. Date columns map to JavaScript Dates as with the previous pg driver.
- `src/config/database.js`: Drizzle over the existing pg pool, plus an explicit transaction client bound to one checked-out connection.
- All repositories and authentication middleware use Drizzle builders. SQL templates remain for PostgreSQL expressions such as NOW(), case-insensitive comparisons, casts, advisory locks and transaction commands.
- Services use begin/commit/rollback explicitly because OTP failures and expired refresh sessions intentionally commit before throwing an API error. A connection with a failed or outstanding transaction is discarded.

## Existing database

No schema-changing command is executed by the server. Existing tables, constraints, indexes and data remain in Supabase. The original introspection SQL contained mismatched index operator classes, so the runtime schema corrects the UUID/timestamp pairings, and the test fixture uses matching operator classes. The generated fixture is for the in-memory test database only.

Do **not** run `drizzle-kit push`, `drizzle-kit migrate` or the introspected initial CREATE TABLE SQL against your existing database. First verify a migration baseline against a disposable clone of the actual Supabase schema, including index definitions, triggers, functions, extensions, RLS and policies. The provided configuration enables future schema tooling; the production migration baseline is intentionally not created/applied by this patch. If a prior local `drizzle.config.ts` exists, use `--config=drizzle.config.js` to disambiguate.

## Behavior checks

Verify email registration (valid and invalid OTP, resend), password reset, login, refresh, Google sign-in, logout, admin CRUD and published/unlisted course visibility on development before production deployment. The isolated tests exercise repositories and selected services but do not contact Google or Resend or reproduce Supabase production concurrency/permissions.
