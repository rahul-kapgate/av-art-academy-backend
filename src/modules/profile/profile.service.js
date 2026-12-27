import { sql } from "drizzle-orm";
import AppError from "../../utils/AppError.js";

const projection = sql`u.id, u.name, u.email, u.mobile,
  u.profile_picture AS "profilePicture", u.auth_provider AS "authProvider",
  u.created_at AS "createdAt", u.updated_at AS "updatedAt"`;
const unavailable = () => new AppError("Session is invalid or expired.", 401);
const result = async (database, query) => {
  const [row] = (await database.execute(query)).rows;
  if (!row) throw unavailable();
  return row;
};

export function createProfileService(database) {
  return {
    get(userId) {
      return result(database, sql`SELECT ${projection} FROM users u
        JOIN roles r ON r.id=u.role_id WHERE u.id=${userId}
        AND r.slug='user' AND u.account_status='active'`);
    },
    update(userId, { name }) {
      // One atomic update: recheck role and account status even if suspension
      // happened after authenticate() accepted the request. Never accept a user ID from the body.
      return result(database, sql`UPDATE users AS u
        SET name=${name}, updated_at=CASE WHEN u.name IS DISTINCT FROM ${name} THEN now() ELSE u.updated_at END
        FROM roles r WHERE u.id=${userId} AND r.id=u.role_id
        AND r.slug='user' AND u.account_status='active'
        RETURNING ${projection}`);
    },
  };
}
