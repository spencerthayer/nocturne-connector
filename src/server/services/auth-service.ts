import { randomUUID } from "crypto";
import { existsSync, mkdirSync, readFileSync } from "fs";
import { CONNECTOR_STATE_DIR, DEVICE_ID_PATH } from "../config";
import { atomicWriteFile } from "../utils/encryption";
import { createLogger } from "../utils/logger";

const log = createLogger("AuthService");

function ensureStateDir(): void {
  if (!existsSync(CONNECTOR_STATE_DIR)) {
    mkdirSync(CONNECTOR_STATE_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadOrCreateDeviceId(): string {
  ensureStateDir();

  if (existsSync(DEVICE_ID_PATH)) {
    const raw = readFileSync(DEVICE_ID_PATH, "utf-8").trim();
    if (raw.length > 0) return raw;
  }

  const id = randomUUID();
  atomicWriteFile(DEVICE_ID_PATH, id, 0o644);
  log.info(`Generated new device id: ${id}`);
  return id;
}

export class AuthService {
  private _deviceId: string;
  private stateChangeCallbacks: ((deviceId: string) => void)[] = [];

  constructor() {
    this._deviceId = loadOrCreateDeviceId();
  }

  async initialize(): Promise<void> {
    this.notifyStateChange();
  }

  get currentDeviceId(): string {
    return this._deviceId;
  }

  onAuthStateChange(callback: (deviceId: string) => void): void {
    this.stateChangeCallbacks.push(callback);
  }

  private notifyStateChange(): void {
    for (const cb of this.stateChangeCallbacks) {
      cb(this._deviceId);
    }
  }

  destroy(): void {
    this.stateChangeCallbacks = [];
  }

  getStatus(): {
    authenticated: boolean;
    deviceId: string;
    isInitializing: boolean;
  } {
    return {
      authenticated: true,
      deviceId: this._deviceId,
      isInitializing: false,
    };
  }
}
