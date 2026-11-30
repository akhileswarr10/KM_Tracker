import { hash, verify, type Algorithm } from "@node-rs/argon2";

const ARGON2ID_ALGORITHM = 2 as Algorithm; // Algorithm.Argon2id

const ARGON2ID_OPTIONS = {
  algorithm: ARGON2ID_ALGORITHM,
  memoryCost: 19456, // 19 MiB (OWASP minimum recommended for argon2id)
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Hash a plaintext password using argon2id.
 */
export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2ID_OPTIONS);
}

/**
 * Verify a plaintext password against an argon2id hash.
 * Returns false on mismatch or malformed hash without throwing.
 */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}
