import { createHash, pbkdf2Sync, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

// Django PBKDF2 hashes remain verifiable during cutover; successful legacy logins are upgraded.
export async function verifyAndUpgradePassword(stored: string, candidate: string,
  save: (hash: string) => Promise<void>): Promise<boolean> {
  if (stored.startsWith("pbkdf2_sha256$")) {
    const [, iterations, salt, expected] = stored.split("$");
    const rounds = Number(iterations);
    if (!iterations || !salt || !expected || !Number.isSafeInteger(rounds) || rounds < 1 || rounds > 10_000_000) return false;
    const actual = pbkdf2Sync(candidate, salt, rounds, 32, "sha256").toString("base64");
    const a = Buffer.from(actual);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
    // Preserve PBKDF2 for legacy passwords >72 bytes; bcrypt would silently truncate them.
    if (Buffer.byteLength(candidate, "utf8") <= 72) {
      await save(await bcrypt.hash(candidate, 12));
    }
    return true;
  }
  if (stored.startsWith("bcrypt_sha256$")) {
    const digest = createHash("sha256").update(candidate).digest("hex");
    return bcrypt.compare(digest, stored.slice("bcrypt_sha256$".length));
  }
  return bcrypt.compare(candidate, stored);
}
