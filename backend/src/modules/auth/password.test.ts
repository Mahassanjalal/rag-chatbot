import { createHash, pbkdf2Sync } from "node:crypto";
import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { verifyAndUpgradePassword } from "./password.js";

describe("verifyAndUpgradePassword", () => {
  it("verifies Django PBKDF2 hashes and upgrades them to bcrypt", async () => {
    const candidate = "legacy-password-123";
    const salt = "django-test-salt";
    const iterations = 120_000;
    const digest = pbkdf2Sync(candidate, salt, iterations, 32, "sha256").toString("base64");
    const stored = `pbkdf2_sha256$${iterations}$${salt}$${digest}`;
    let upgraded = "";

    const valid = await verifyAndUpgradePassword(stored, candidate, async hash => { upgraded = hash; });

    expect(valid).toBe(true);
    expect(upgraded).not.toBe("");
    expect(await bcrypt.compare(candidate, upgraded)).toBe(true);
  });

  it("rejects an incorrect password without upgrading the hash", async () => {
    const digest = pbkdf2Sync("right-password", "salt", 120_000, 32, "sha256").toString("base64");
    const stored = `pbkdf2_sha256$120000$salt$${digest}`;
    let upgraded = false;

    const valid = await verifyAndUpgradePassword(stored, "wrong-password", async () => { upgraded = true; });

    expect(valid).toBe(false);
    expect(upgraded).toBe(false);
  });

  it("keeps long legacy PBKDF2 passwords on PBKDF2 instead of truncating them during bcrypt upgrade", async () => {
    const candidate = "x".repeat(80);
    const digest = pbkdf2Sync(candidate, "long-password-salt", 120_000, 32, "sha256").toString("base64");
    const stored = `pbkdf2_sha256$120000$long-password-salt$${digest}`;
    let upgraded = false;

    const valid = await verifyAndUpgradePassword(stored, candidate, async () => { upgraded = true; });

    expect(valid).toBe(true);
    expect(upgraded).toBe(false);
  });

  it("rejects malformed or excessive PBKDF2 iteration counts", async () => {
    const valid = await verifyAndUpgradePassword(
      "pbkdf2_sha256$999999999999999999999$test$invalid",
      "candidate",
      async () => undefined
    );
    expect(valid).toBe(false);
  });

  it("verifies Django bcrypt_sha256 hashes", async () => {
    const candidate = "legacy-bcrypt-password";
    const digest = createHash("sha256").update(candidate).digest("hex");
    const stored = `bcrypt_sha256$${await bcrypt.hash(digest, 4)}`;

    expect(await verifyAndUpgradePassword(stored, candidate, async () => undefined)).toBe(true);
  });

  it("verifies native bcrypt hashes", async () => {
    const candidate = "node-bcrypt-password";
    const stored = await bcrypt.hash(candidate, 4);

    expect(await verifyAndUpgradePassword(stored, candidate, async () => undefined)).toBe(true);
  });
});
