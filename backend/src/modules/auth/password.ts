import { createHash, pbkdf2, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

// Keep expensive legacy PBKDF2 verification off the event loop.
function derivePbkdf2(candidate: string, salt: string, rounds: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    pbkdf2(candidate, salt, rounds, 32, "sha256", (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

// Django PBKDF2 hashes remain verifiable during cutover; successful legacy logins are upgraded.
export async function verifyAndUpgradePassword(stored: string, candidate: string,
  save: (hash: string) => Promise<void>): Promise<boolean> {
  if (stored.startsWith("pbkdf2_sha256$")) {
    const [, iterations, salt, expected] = stored.split("$");
    const rounds = Number(iterations);
    if (!iterations || !salt || !expected || !Number.isSafeInteger(rounds) || rounds < 1 || rounds > 10_000_000) return false;
    const actual = (await derivePbkdf2(candidate, salt, rounds)).toString("base64");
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
