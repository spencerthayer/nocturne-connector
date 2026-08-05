import { createLogger } from "../utils/logger";
import { DAEMON_RPC_HOST, DAEMON_RPC_PORT } from "../config";
import type { Socket } from "bun";

const log = createLogger("RpcTcpClient");

export type TcpDataHandler = (data: Buffer) => void;
export type TcpDisconnectHandler = () => void;

export class RpcTcpClient {
  private socket: Socket<undefined> | null = null;
  private onData: TcpDataHandler | null = null;
  private onDisconnect: TcpDisconnectHandler | null = null;
  private _connected = false;
  private _host: string;
  private _port: number;
  private _generation = 0;

  constructor(host?: string, port?: number) {
    this._host = host ?? DAEMON_RPC_HOST;
    this._port = port ?? DAEMON_RPC_PORT;
  }

  setDataHandler(handler: TcpDataHandler): void {
    this.onData = handler;
  }

  setDisconnectHandler(handler: TcpDisconnectHandler): void {
    this.onDisconnect = handler;
  }

  get connected(): boolean {
    return this._connected;
  }

  get address(): string {
    return `${this._host}:${this._port}`;
  }

  async connect(): Promise<void> {
    if (this._connected) {
      log.warn("Already connected, disconnecting first");
      this.disconnect();
    }

    this._generation++;
    const gen = this._generation;

    log.info(`Connecting TCP to ${this._host}:${this._port}`);

    const self = this;
    const socket = await Bun.connect({
      hostname: this._host,
      port: this._port,
      socket: {
        data(_socket, data) {
          if (gen !== self._generation) return;
          self.onData?.(Buffer.from(data));
        },
        close() {
          if (gen !== self._generation) return;
          log.info(`TCP connection closed to ${self._host}:${self._port}`);
          self._connected = false;
          self.socket = null;
          self.onDisconnect?.();
        },
        error(_socket, err) {
          if (gen !== self._generation) return;
          log.warn(`TCP socket error: ${err.message}`);
        },
        connectError(_socket, err) {
          log.warn(`TCP connect error to ${self._host}:${self._port}: ${err.message}`);
        },
        open() {
          if (gen !== self._generation) return;
          log.info(`TCP connected to ${self._host}:${self._port}`);
        },
      },
    });

    this.socket = socket;
    this._connected = true;
  }

  write(data: Buffer | Uint8Array): void {
    if (!this.socket || !this._connected) {
      throw new Error("TCP not connected");
    }
    this.socket.write(data);
  }

  disconnect(): void {
    this._generation++;
    if (this.socket) {
      try {
        this.socket.end();
      } catch {}
      this.socket = null;
    }
    this._connected = false;
  }
}
