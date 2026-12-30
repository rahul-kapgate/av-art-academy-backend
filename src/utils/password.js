import argon2 from "argon2";
import bcrypt from "bcryptjs";

const ARGON_OPTIONS = {
  type: argon2.argon2id,

  memoryCost: 19456,

  timeCost: 2,

  parallelism: 1,
};

export const hashPassword = async (password) => {
  return argon2.hash(password, ARGON_OPTIONS);
};

// Legacy Artistic Vickey hashes use bcrypt. Never bcrypt-hash new passwords.
export const isLegacyPasswordHash = (hash) =>
  typeof hash === "string" && /^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/.test(hash);

// Bcrypt only verifies the first 72 UTF-8 bytes. Do not silently replace a
// legacy hash with an ambiguous full-password hash at that boundary.
export const canUpgradeLegacyPassword = (hash, password) =>
  isLegacyPasswordHash(hash) && Buffer.byteLength(password, "utf8") < 72;

export const verifyPassword = async (passwordHash, password) => {
  if (typeof passwordHash !== "string" || typeof password !== "string") {
    return false;
  }

  if (isLegacyPasswordHash(passwordHash)) {
    return bcrypt.compare(password, passwordHash);
  }

  if (/^\$argon2(?:id|i|d)\$/.test(passwordHash)) {
    return argon2.verify(passwordHash, password);
  }

  return false;
};
