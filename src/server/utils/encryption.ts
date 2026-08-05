import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from "crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  chmodSync,
  openSync,
  fsyncSync,
  closeSync,
  unlinkSync,
} from "fs";
import { dirname } from "path";
import { CONNECTOR_STATE_DIR, ENCRYPTION_SECRET_PATH } from "../config";

const APP_SALT = "com.nocturne-unchained.encryption.v1";
const ITERATIONS = 100_000;
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const SECRET_BYTES = 32;

function ensureStateDir(): void {
  if (!existsSync(CONNECTOR_STATE_DIR)) {
    mkdirSync(CONNECTOR_STATE_DIR, { recursive: true, mode: 0o700 });
  }
}

function fsyncDir(dirPath: string): void {
  try {
    const fd = openSync(dirPath, "r");
    fsyncSync(fd);
    closeSync(fd);
  } catch {
    // directory fsync is best-effort on some filesystems
  }
}

export function atomicWriteFile(filePath: string, data: string | Buffer, mode?: number): void {
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    writeFileSync(tmp, data, mode !== undefined ? { mode } : undefined);
    const fd = openSync(tmp, "r");
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, filePath);
    fsyncDir(dir);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {}
    throw err;
  }
}

function loadOrCreateSecret(): Buffer {
  ensureStateDir();

  if (existsSync(ENCRYPTION_SECRET_PATH)) {
    const raw = readFileSync(ENCRYPTION_SECRET_PATH);
    if (raw.length === SECRET_BYTES) return raw;
    throw new Error(
      `Encryption secret at ${ENCRYPTION_SECRET_PATH} has invalid length ` +
      `(${raw.length} bytes, expected ${SECRET_BYTES}). ` +
      "Refusing to overwrite — delete the file manually to regenerate.",
    );
  }

  const secret = randomBytes(SECRET_BYTES);
  atomicWriteFile(ENCRYPTION_SECRET_PATH, secret, 0o600);
  return secret;
}

let cachedSecret: Buffer | null = null;

function getSecret(): Buffer {
  if (!cachedSecret) {
    cachedSecret = loadOrCreateSecret();
  }
  return cachedSecret;
}

function deriveKey(): Buffer {
  const secret = getSecret();
  const salt = Buffer.from(APP_SALT, "utf-8");
  return pbkdf2Sync(secret, salt, ITERATIONS, KEY_LENGTH, "sha256");
}

export function encrypt(plaintext: string): string {
  const key = deriveKey();
  const nonce = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf-8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([nonce, encrypted, tag]);
  return combined.toString("base64");
}

export function decrypt(ciphertext: string): string {
  const key = deriveKey();
  const combined = Buffer.from(ciphertext, "base64");

  if (combined.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error("Invalid encrypted data format");
  }

  const nonce = combined.subarray(0, IV_LENGTH);
  const tag = combined.subarray(combined.length - TAG_LENGTH);
  const encrypted = combined.subarray(IV_LENGTH, combined.length - TAG_LENGTH);

  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString("utf-8");
}
