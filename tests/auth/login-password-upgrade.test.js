import { jest } from "@jest/globals";
import bcrypt from "bcryptjs";
import { hashPassword, verifyPassword } from "../../src/utils/password.js";

const client = {
  begin: jest.fn(), commit: jest.fn(), rollback: jest.fn(),
  release: jest.fn(), execute: jest.fn(),
};
const repository = {
  findUserByEmail: jest.fn(),
  findUserByIdForUpdate: jest.fn(),
  upgradeLegacyPasswordHash: jest.fn(),
  revokeSameDeviceSession: jest.fn(),
  createSession: jest.fn(),
};
const recoveryChallenge = jest.fn();

jest.unstable_mockModule("../../src/modules/auth/login/login.repository.js", () => repository);
jest.unstable_mockModule("../../src/config/database.js", () => ({
  acquireTransactionClient: async () => client,
}));
jest.unstable_mockModule("../../src/config/env.js", () => ({
  env: { sessionExpiryDays: 30, accessTokenExpiryMinutes: 15 },
}));
jest.unstable_mockModule("../../src/modules/auth/account-deletion/account-deletion.recovery.js", () => ({
  recoveryChallenge,
}));
jest.unstable_mockModule("../../src/utils/accessToken.js", () => ({
  generateAccessToken: () => "test-access-token",
}));
jest.unstable_mockModule("../../src/utils/refreshToken.js", () => ({
  generateRefreshToken: () => "test-refresh-token",
  hashRefreshToken: () => "test-refresh-token-hash",
}));

const { loginUser } = await import("../../src/modules/auth/login/login.service.js");

describe("Legacy password upgrade on login", () => {
  const password = "ExamplePassword!123";
  const input = { email: "student@example.test", password, platform: "web", deviceId: "device" };
  let legacyHash;
  let argonHash;
  let user;

  beforeAll(async () => {
    legacyHash = await bcrypt.hash(password, 10);
    argonHash = await hashPassword(password);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    user = {
      id: "student", name: "Student", email: input.email, role: "user",
      auth_provider: "both", account_status: "active",
      password_hash: legacyHash, password_changed_at: null,
    };
    repository.findUserByEmail.mockResolvedValue(user);
    repository.findUserByIdForUpdate.mockResolvedValue(user);
    repository.createSession.mockResolvedValue({ session_id: "session", platform: "web" });
    recoveryChallenge.mockReturnValue(null);
  });

  it("writes a valid Argon2id hash before committing the successful session", async () => {
    const result = await loginUser(input);
    expect(result.accessToken).toBe("test-access-token");
    expect(repository.upgradeLegacyPasswordHash).toHaveBeenCalledTimes(1);
    const [userId, newHash, transaction] = repository.upgradeLegacyPasswordHash.mock.calls[0];
    expect(userId).toBe(user.id);
    expect(transaction).toBe(client);
    expect(newHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(newHash, password)).toBe(true);
    expect(repository.upgradeLegacyPasswordHash.mock.invocationCallOrder[0])
      .toBeLessThan(client.commit.mock.invocationCallOrder[0]);
    expect(client.commit).toHaveBeenCalled();
  });

  it("does not rewrite an already migrated user's Argon2id hash", async () => {
    user.password_hash = argonHash;
    await loginUser(input);
    expect(repository.upgradeLegacyPasswordHash).not.toHaveBeenCalled();
    expect(repository.createSession).toHaveBeenCalled();
  });

  it("does not write anything for invalid credentials", async () => {
    await expect(loginUser({ ...input, password: "wrong" })).rejects.toMatchObject({ statusCode: 401 });
    expect(repository.upgradeLegacyPasswordHash).not.toHaveBeenCalled();
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it("does not overwrite a concurrent password reset", async () => {
    repository.findUserByIdForUpdate.mockResolvedValue({ ...user, password_hash: argonHash });
    await expect(loginUser(input)).rejects.toMatchObject({ statusCode: 401 });
    expect(repository.upgradeLegacyPasswordHash).not.toHaveBeenCalled();
    expect(repository.createSession).not.toHaveBeenCalled();
    expect(client.rollback).toHaveBeenCalled();
  });

  it("does not upgrade or create sessions for accounts requiring recovery", async () => {
    recoveryChallenge.mockReturnValue({ status: 409, code: "ACCOUNT_PENDING_DELETION" });
    const result = await loginUser(input);
    expect(result.recovery.code).toBe("ACCOUNT_PENDING_DELETION");
    expect(repository.upgradeLegacyPasswordHash).not.toHaveBeenCalled();
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it("does not upgrade a user denied the required role", async () => {
    await expect(loginUser({ ...input, requiredRole: "admin" })).rejects.toMatchObject({ statusCode: 403 });
    expect(repository.upgradeLegacyPasswordHash).not.toHaveBeenCalled();
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it("allows a long bcrypt password to log in without silently changing its semantics", async () => {
    const long = "a".repeat(73);
    user.password_hash = await bcrypt.hash(long, 4);
    await loginUser({ ...input, password: long });
    expect(repository.upgradeLegacyPasswordHash).not.toHaveBeenCalled();
    expect(repository.createSession).toHaveBeenCalled();
  });

  it("rolls back the transaction if session creation fails after rehashing", async () => {
    repository.createSession.mockRejectedValue(new Error("session failure"));
    await expect(loginUser(input)).rejects.toThrow("session failure");
    expect(repository.upgradeLegacyPasswordHash).toHaveBeenCalled();
    expect(client.rollback).toHaveBeenCalled();
    expect(client.commit).not.toHaveBeenCalled();
  });
});
