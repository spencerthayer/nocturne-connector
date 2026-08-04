import { existsSync, readFileSync } from "fs";
import { SPOTIFY_CREDENTIALS_PATH } from "../config";
import { encrypt, decrypt, atomicWriteFile } from "../utils/encryption";
import { createLogger } from "../utils/logger";

const log = createLogger("SpotifyDatabase");

export interface SpotifyDatabaseCredentials {
  accessToken: string;
  refreshToken: string;
  scope: string | null;
  tokenType: string;
  accessTokenExpiresAt: Date;
}

interface StoredCredentials {
  access_token: string;
  refresh_token: string;
  scope: string;
  token_type: string;
  access_token_expires_at: string;
}

export class SpotifyDatabaseStorage {
  async saveCredentials(
    accessToken: string,
    refreshToken: string,
    scope: string | null,
    tokenType: string,
    expiresAt: Date,
    _userID: string,
  ): Promise<void> {
    const payload: StoredCredentials = {
      access_token: accessToken,
      refresh_token: refreshToken,
      scope: scope ?? "",
      token_type: tokenType,
      access_token_expires_at: expiresAt.toISOString(),
    };

    const plaintext = JSON.stringify(payload);
    const ciphertext = encrypt(plaintext);
    atomicWriteFile(SPOTIFY_CREDENTIALS_PATH, ciphertext, 0o600);
    log.info("Saved Spotify credentials locally");
  }

  async loadCredentials(_userID: string): Promise<SpotifyDatabaseCredentials> {
    if (!existsSync(SPOTIFY_CREDENTIALS_PATH)) {
      throw new Error("No credentials found");
    }

    const ciphertext = readFileSync(SPOTIFY_CREDENTIALS_PATH, "utf-8");
    const plaintext = decrypt(ciphertext);
    const row: StoredCredentials = JSON.parse(plaintext);

    const expiresAt = new Date(row.access_token_expires_at);
    if (isNaN(expiresAt.getTime())) throw new Error("Invalid expiration date format");

    return {
      accessToken: row.access_token,
      refreshToken: row.refresh_token,
      scope: row.scope || null,
      tokenType: row.token_type,
      accessTokenExpiresAt: expiresAt,
    };
  }

  async deleteCredentials(_userID: string): Promise<void> {
    try {
      if (existsSync(SPOTIFY_CREDENTIALS_PATH)) {
        const { unlinkSync } = require("fs");
        unlinkSync(SPOTIFY_CREDENTIALS_PATH);
      }
    } catch {}
  }
}
