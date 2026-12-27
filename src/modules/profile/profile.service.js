import { sql } from "drizzle-orm";
import AppError from "../../utils/AppError.js";
import logger from "../../config/logger.js";
import { getSignedUrl } from "../../services/storage/storage.service.js";

const projection = sql`u.id, u.name, u.email, u.mobile,
  u.profile_picture AS "externalPicture", u.auth_provider AS "authProvider",
  u.avatar_storage_provider AS "storageProvider", u.avatar_storage_bucket AS "storageBucket",
  u.avatar_object_key AS "objectKey", (u.password_hash IS NOT NULL) AS "canChangeEmail",
  u.created_at AS "createdAt", u.updated_at AS "updatedAt"`;
const unavailable = () => new AppError("Session is invalid or expired.", 401);

export function createProfileService(database, { signUrl = getSignedUrl } = {}) {
  // An uploaded picture is private, so return a five-minute signed URL. Otherwise
  // use the picture provided by Google. Storage details never reach the client.
  async function present({ externalPicture, storageProvider, storageBucket, objectKey, ...row }) {
    let profilePicture = externalPicture;
    if (objectKey) {
      try {
        profilePicture = await signUrl({ storageProvider, storageBucket, objectKey });
      } catch {
        // A picture problem must not make the whole profile unavailable.
        logger.warn("Unable to sign student profile picture URL");
        profilePicture = null;
      }
    }
    return {
      ...row, profilePicture, hasUploadedPicture: Boolean(objectKey),
      createdAt: new Date(row.createdAt).toISOString(), updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }
  async function result(query) {
    const [row] = (await database.execute(query)).rows;
    if (!row) throw unavailable();
    return present(row);
  }
  return {
    get(userId) {
      return result(sql`SELECT ${projection} FROM users u
        JOIN roles r ON r.id=u.role_id WHERE u.id=${userId}
        AND r.slug='user' AND u.account_status='active'`);
    },
    async update(userId, input) {
      const name = input.name === undefined ? sql`u.name` : sql`${input.name}::varchar`;
      const mobile = input.mobile === undefined ? sql`u.mobile` : sql`${input.mobile}::varchar`;
      try {
        // One atomic update: recheck role and account status even if suspension
        // happened after authenticate() accepted the request. Never accept a user ID from the body.
        return await result(sql`UPDATE users AS u
          SET name=${name}, mobile=${mobile}, updated_at=CASE WHEN u.name IS DISTINCT FROM ${name}
            OR u.mobile IS DISTINCT FROM ${mobile} THEN now() ELSE u.updated_at END
          FROM roles r WHERE u.id=${userId} AND r.id=u.role_id
          AND r.slug='user' AND u.account_status='active'
          RETURNING ${projection}`);
      } catch (error) {
        const cause = error.cause ?? error;
        if (cause.code === "23505" && cause.constraint === "users_mobile_unique") {
          throw new AppError("This mobile number is already used by another account.", 409, { code: "MOBILE_ALREADY_REGISTERED" });
        }
        throw error;
      }
    },
  };
}
