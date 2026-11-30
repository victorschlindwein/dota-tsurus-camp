import crypto from "node:crypto";

const SCRYPT_PREFIX = "scrypt";
const SALT_BYTES = 16;
const KEY_LENGTH = 64;

/**
 * Hashes a plaintext password using Node's native scrypt with a random 16-byte salt.
 * Output format: `scrypt$<saltHex>$<hashHex>`.
 */
export function hashPassword(password: string): string {
  if (!password || password.length === 0) {
    throw new Error("Password must not be empty.");
  }
  const saltHex = crypto.randomBytes(SALT_BYTES).toString("hex");
  const derived = crypto.scryptSync(password, saltHex, KEY_LENGTH);
  return `${SCRYPT_PREFIX}$${saltHex}$${derived.toString("hex")}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt$<saltHex>$<hashHex>` hash
 * using constant-time comparison.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 3) {
    return false;
  }

  const [prefix, saltHex, hashHex] = parts;
  if (prefix !== SCRYPT_PREFIX || !saltHex || !hashHex) {
    return false;
  }

  if (!/^[0-9a-f]+$/i.test(hashHex) || hashHex.length !== KEY_LENGTH * 2) {
    return false;
  }

  try {
    const expected = Buffer.from(hashHex, "hex");
    const actual = crypto.scryptSync(password, saltHex, KEY_LENGTH);
    if (expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
