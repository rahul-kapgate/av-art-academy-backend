import { eq, sql } from "drizzle-orm";
import { users, roles } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

const googleUserFields = fields(users, "id", "name", "email", "mobile", "profile_picture",
  "google_id", "auth_provider", "password_hash", "password_changed_at", "account_status", "deletion_requested_at", "deletion_scheduled_at");

export const findUserByGoogleIdForUpdate = async (googleId, client) => {
  const [user] = await client.select(googleUserFields).from(users)
    .where(eq(users.googleId, googleId)).limit(1).for("update");
  return user ?? null;
};

export const findUserByEmailForUpdate = async (email, client) => {
  const [user] = await client.select(googleUserFields).from(users)
    .where(sql`LOWER(${users.email}) = LOWER(${email})`).limit(1).for("update");
  return user ?? null;
};

export const linkGoogleAccount = async ({ userId, googleId }, client) => {
  const [user] = await client.update(users).set({
    googleId,
    authProvider: sql`CASE WHEN ${users.passwordHash} IS NOT NULL THEN 'both' ELSE 'google' END`,
    updatedAt: sql`NOW()`,
  }).where(eq(users.id, userId)).returning(googleUserFields);
  return user;
};

export const createGoogleUser = async ({ name, email, googleId, profilePicture }, client) => {
  const [user] = await client.insert(users).values({
    name, email, googleId, profilePicture: profilePicture ?? null, authProvider: "google",
    passwordHash: null,
    roleId: sql`(${client.select({ id: roles.id }).from(roles).where(eq(roles.slug, "user"))})`,
  }).returning({ ...googleUserFields, role_id: users.roleId });
  return user;
};
