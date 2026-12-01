import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function deriveKeyFromSecret(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Derives the primary 32-byte encryption key (`TOKEN_ENCRYPTION_KEY`, falling back to
 * `SUPABASE_SERVICE_ROLE_KEY` for backward compatibility). Fails closed in production
 * if no secret is configured.
 */
function getPrimaryEncryptionKey(): Buffer {
  const primary = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (primary) {
    return deriveKeyFromSecret(primary);
  }

  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (serviceRole) {
    return deriveKeyFromSecret(serviceRole);
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Missing TOKEN_ENCRYPTION_KEY (or SUPABASE_SERVICE_ROLE_KEY) environment variable."
    );
  }

  return deriveKeyFromSecret("local-dev-only-fallback-encryption-key-32b");
}

function getDecryptionCandidateKeys(): Buffer[] {
  const keys: Buffer[] = [getPrimaryEncryptionKey()];
  const primary = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  const legacy = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  // Support decrypting tokens previously encrypted with SUPABASE_SERVICE_ROLE_KEY during key rotation
  if (primary && legacy && primary !== legacy) {
    keys.push(deriveKeyFromSecret(legacy));
  }

  return keys;
}

/**
 * Encrypts sensitive tokens at rest using AES-256-GCM.
 * Returns a hex-encoded string formatted as: {iv}:{tag}:{encryptedText}
 */
export function encryptToken(plainText: string): string {
  if (!plainText) return "";
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = getPrimaryEncryptionKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });

  let encrypted = cipher.update(plainText, "utf8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Decrypts a token encrypted with AES-256-GCM, enforcing strict IV and 128-bit auth tag lengths.
 */
export function decryptToken(encryptedString: string): string {
  if (!encryptedString) return "";

  const parts = encryptedString.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token format");
  }

  const [ivHex, tagHex, encryptedText] = parts;
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");

  if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH) {
    throw new Error("Invalid encrypted token parameter length");
  }

  const candidateKeys = getDecryptionCandidateKeys();
  for (const key of candidateKeys) {
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
        authTagLength: TAG_LENGTH,
      });
      decipher.setAuthTag(tag);

      let decrypted = decipher.update(encryptedText, "hex", "utf8");
      decrypted += decipher.final("utf8");
      return decrypted;
    } catch {
      // Try next key during rotation
    }
  }

  console.error("Token decryption failed across configured keys.");
  throw new Error("Unable to decrypt token");
}
