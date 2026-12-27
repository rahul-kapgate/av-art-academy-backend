import { sql } from "drizzle-orm";
import AppError from "../../utils/AppError.js";

const rows = async (tx, query) => (await tx.execute(query)).rows;
const missing = () => new AppError("Student not found.", 404);
export function createStudentAccountService(database, clock = () => new Date()) {
  async function student(tx, id, lock = false) {
    const [row] = await rows(tx, sql`SELECT u.id, u.account_status AS "accountStatus"
      FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=${id} AND r.slug='user'
      ${lock ? sql`FOR UPDATE OF u` : sql``}`);
    if (!row) throw missing();
    return row;
  }
  async function view(tx, id, now) {
    const user = await student(tx, id);
    const [{activeSessions}] = await rows(tx, sql`SELECT count(*)::int AS "activeSessions"
      FROM user_sessions WHERE user_id=${id} AND revoked_at IS NULL AND expires_at>${now.toISOString()}::timestamptz`);
    const actions = await rows(tx, sql`SELECT a.id, a.action, a.reason, a.revoked_sessions AS "revokedSessions",
      a.created_at AS "createdAt", u.name AS "adminName"
      FROM student_account_actions a LEFT JOIN users u ON u.id=a.admin_id
      WHERE a.student_id=${id} ORDER BY a.created_at DESC, a.id DESC LIMIT 20`);
    return { ...user, activeSessions, actions };
  }
  async function change(id, actorId, input, logoutOnly) {
    return database.transaction(async tx => {
      const current = await student(tx, id, true);
      const now = clock(), stamp = now.toISOString();
      if (current.accountStatus === "pending_deletion") {
        throw new AppError("Student is scheduled for deletion. Account management is unavailable.", 409);
      }
      if (!logoutOnly && current.accountStatus === input.status) {
        return { changed: false, revokedSessions: 0, account: await view(tx, id, now) };
      }
      const action = logoutOnly ? "sessions_revoked" : input.status === "suspended" ? "suspended" : "reactivated";
      let revokedSessions = 0;
      if (!logoutOnly) {
        await tx.execute(sql`UPDATE users SET account_status=${input.status}, updated_at=${stamp}::timestamptz
          WHERE id=${id}`);
      }
      if (logoutOnly || action === "suspended") {
        const reason = logoutOnly ? "admin_logout" : "admin_suspension";
        const [result] = await rows(tx, sql`WITH revoked AS (
          UPDATE user_sessions SET revoked_at=${stamp}::timestamptz, updated_at=${stamp}::timestamptz,
            revoked_reason=${reason} WHERE user_id=${id} AND revoked_at IS NULL RETURNING session_id
          ) SELECT count(*)::int AS count FROM revoked`);
        revokedSessions = result.count;
      }
      if (action === "suspended") {
        await tx.execute(sql`UPDATE password_reset_sessions SET revoked_at=${stamp}::timestamptz
          WHERE user_id=${id} AND revoked_at IS NULL AND consumed_at IS NULL`);
        await tx.execute(sql`UPDATE otp_verifications SET expires_at=${stamp}::timestamptz
          WHERE user_id=${id} AND verified_at IS NULL AND expires_at>${stamp}::timestamptz`);
      }
      await tx.execute(sql`INSERT INTO student_account_actions(student_id,admin_id,action,reason,revoked_sessions,created_at)
        VALUES (${id},${actorId},${action},${input.reason},${revokedSessions},${stamp}::timestamptz)`);
      return { changed: true, revokedSessions, account: await view(tx, id, now) };
    });
  }
  return {
    get: id => database.transaction(tx => view(tx, id, clock()), { isolationLevel: "repeatable read", accessMode: "read only" }),
    status: (id, actorId, input) => change(id, actorId, input, false),
    revoke: (id, actorId, input) => change(id, actorId, input, true),
  };
}
