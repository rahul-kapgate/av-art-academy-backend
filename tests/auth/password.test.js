import bcrypt from "bcryptjs";
import { canUpgradeLegacyPassword, hashPassword, verifyPassword } from "../../src/utils/password.js";

describe("Password hashing compatibility", () => {
  const password = "TestPassword!123";
  let bcryptHash;
  let argonHash;

  beforeAll(async () => {
    bcryptHash = await bcrypt.hash(password, 10);
    argonHash = await hashPassword(password);
  });

  it("verifies migrated bcrypt passwords and rejects incorrect passwords", async () => {
    expect(bcryptHash).toMatch(/^\$2b\$10\$/);
    expect(await verifyPassword(bcryptHash, password)).toBe(true);
    expect(await verifyPassword(bcryptHash, "incorrect")).toBe(false);
    expect(canUpgradeLegacyPassword(bcryptHash, password)).toBe(true);
  });

  it("continues to create and verify Argon2id passwords", async () => {
    expect(argonHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(argonHash, password)).toBe(true);
    expect(await verifyPassword(argonHash, "incorrect")).toBe(false);
    expect(canUpgradeLegacyPassword(argonHash, password)).toBe(false);
  });

  it("rejects missing and unsupported password hashes", async () => {
    for (const hash of [null, "", "invalid", "$2b$10$invalid"]) {
      expect(await verifyPassword(hash, password)).toBe(false);
    }
  });

  it("does not silently upgrade ambiguous passwords at bcrypt's 72-byte limit", async () => {
    const longPassword = "é".repeat(37);
    const legacy = await bcrypt.hash(longPassword, 4);
    expect(await verifyPassword(legacy, longPassword)).toBe(true);
    expect(canUpgradeLegacyPassword(legacy, longPassword)).toBe(false);
    expect(canUpgradeLegacyPassword(legacy, "a".repeat(72))).toBe(false);
  });
});
