import { and, eq, sql } from "drizzle-orm";
import { users, roles } from "../../db/schema.js";
import AppError from "../../utils/AppError.js";
import * as storage from "../../services/storage/storage.service.js";
import { queueCleanup, removeCleanup } from "../resources/resource.repository.js";
import { avatarLocation } from "./profile-picture.location.js";
import { preparePicture } from "./profile-picture.image.js";

async function lockStudent(tx, userId) {
  const [row] = await tx.select({
    storageProvider: users.avatarStorageProvider, storageBucket: users.avatarStorageBucket, objectKey: users.avatarObjectKey,
  }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.id, userId), eq(roles.slug, "user"), eq(users.accountStatus, "active")))
    .for("update", { of: users });
  if (!row) throw new AppError("Session is invalid or expired.", 401);
  return row;
}

export function createProfilePictureService(database, store = storage) {
  return {
    async replace(userId, bytes, mimeType) {
      const picture = await preparePicture(bytes, mimeType);
      const object = store.createImageLocation(userId, "webp", "users/avatars");
      // Queue the new key BEFORE upload; if the upload or database commit fails,
      // the storage cleanup job removes the unused file later.
      await queueCleanup(database, object, new Date(Date.now() + 3600000));
      await store.uploadFile(object, picture, "image/webp");
      await database.transaction(async tx => {
        const previous = await lockStudent(tx, userId);
        await tx.update(users).set({
          avatarStorageProvider: object.storageProvider, avatarStorageBucket: object.storageBucket,
          avatarObjectKey: object.objectKey, updatedAt: sql`now()`,
        }).where(eq(users.id, userId));
        await queueCleanup(tx, avatarLocation(previous));
        await removeCleanup(tx, object);
      });
    },
    async remove(userId) {
      await database.transaction(async tx => {
        const previous = await lockStudent(tx, userId);
        // Also clear a Google picture, so "remove" always shows the initial.
        await tx.update(users).set({
          avatarStorageProvider: null, avatarStorageBucket: null, avatarObjectKey: null,
          profilePicture: null, updatedAt: sql`now()`,
        }).where(eq(users.id, userId));
        await queueCleanup(tx, avatarLocation(previous));
      });
    },
  };
}
