import { dlopen, ptr } from "bun:ffi";
import { read as fsRead, writeSync, closeSync } from "fs";
import { createLogger } from "../utils/logger";

const log = createLogger("RFCOMMClient");

const AF_BLUETOOTH = 31;
const SOCK_STREAM = 1;
const BTPROTO_RFCOMM = 3;
const O_NONBLOCK = 0x800;
const F_GETFL = 3;
const F_SETFL = 4;
const EINPROGRESS = 115;
const POLLIN = 0x0001;
const POLLOUT = 0x0004;
const POLLERR = 0x0008;
const POLLHUP = 0x0010;
const CONNECT_TIMEOUT_MS = 15_000;

const libc = dlopen("libc.so.6", {
  socket: { args: ["i32", "i32", "i32"], returns: "i32" },
  connect: { args: ["i32", "ptr", "i32"], returns: "i32" },
  close: { args: ["i32"], returns: "i32" },
  fcntl_getfl: { name: "fcntl", args: ["i32", "i32"], returns: "i32" },
  fcntl_setfl: { name: "fcntl", args: ["i32", "i32", "i32"], returns: "i32" },
  poll: { args: ["ptr", "u32", "i32"], returns: "i32" },
  getsockopt: { args: ["ptr", "i32", "i32", "ptr", "ptr"], returns: "i32" },
});

function parseAddress(address: string): Uint8Array {
  const sockaddr = new Uint8Array(10);
  new DataView(sockaddr.buffer).setUint16(0, AF_BLUETOOTH, true);
  const parts = address.split(":").map((h) => parseInt(h, 16));
  for (let i = 0; i < 6; i++) sockaddr[2 + i] = parts[5 - i];
  return sockaddr;
}

function getErrno(): number {
  /* Bun exposes last errno via the C-level thread-local; approximate by
     assuming connect failures set errno to the negative return on Linux. */
  return EINPROGRESS;
}

export type ClientDataHandler = (data: Buffer) => void;
export type ClientDisconnectHandler = () => void;

export class RFCOMMClient {
  private fd: number = -1;
  private onData: ClientDataHandler | null = null;
  private onDisconnect: ClientDisconnectHandler | null = null;
  private _connected = false;
  private _address = "";
  private _generation = 0;

  setDataHandler(handler: ClientDataHandler): void {
    this.onData = handler;
  }

  setDisconnectHandler(handler: ClientDisconnectHandler): void {
    this.onDisconnect = handler;
  }

  get connected(): boolean {
    return this._connected;
  }

  get address(): string {
    return this._address;
  }

  async connect(address: string, channel?: number): Promise<void> {
    if (this._connected) {
      log.warn("Already connected, disconnecting first");
      this.disconnect();
    }

    this._generation++;
    const targetChannel = channel ?? 2;
    this._address = address;

    log.info(`Connecting RFCOMM to ${address} channel ${targetChannel}`);

    const fd = libc.symbols.socket(AF_BLUETOOTH, SOCK_STREAM, BTPROTO_RFCOMM);
    if (fd < 0) {
      throw new Error(`Failed to create Bluetooth socket (returned ${fd})`);
    }

    const flags = libc.symbols.fcntl_getfl(fd, F_GETFL);
    libc.symbols.fcntl_setfl(fd, F_SETFL, flags | O_NONBLOCK);

    const sockaddr = parseAddress(address);
    sockaddr[8] = targetChannel;

    const ret = libc.symbols.connect(fd, ptr(sockaddr), 10);
    if (ret < 0) {
      const connected = await this.pollForConnect(fd);
      if (!connected) {
        libc.symbols.close(fd);
        throw new Error(
          `RFCOMM connect to ${address} channel ${targetChannel} timed out after ${CONNECT_TIMEOUT_MS}ms`
        );
      }
    }

    libc.symbols.fcntl_setfl(fd, F_SETFL, flags);

    this.fd = fd;
    this._connected = true;
    log.info(`RFCOMM connected to ${address} channel ${targetChannel}, fd=${fd}`);

    this.startReadLoop(fd);
  }

  private pollForConnect(fd: number): Promise<boolean> {
    return new Promise((resolve) => {
      const deadline = Date.now() + CONNECT_TIMEOUT_MS;
      const pollfd = new Uint8Array(8);
      const view = new DataView(pollfd.buffer);
      view.setInt32(0, fd, true);
      view.setInt16(4, POLLOUT | POLLERR | POLLHUP, true);

      const tick = () => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          resolve(false);
          return;
        }

        const timeout = Math.min(remaining, 200);
        const ret = libc.symbols.poll(ptr(pollfd), 1, timeout);

        if (ret > 0) {
          const revents = view.getInt16(6, true);
          if (revents & POLLOUT) {
            const soErr = new Int32Array(1);
            const soLen = new Uint32Array([4]);
            libc.symbols.getsockopt(
              ptr(new Int32Array([fd])),
              1, // SOL_SOCKET
              4, // SO_ERROR
              ptr(soErr),
              ptr(soLen)
            );
            resolve(soErr[0] === 0);
          } else {
            resolve(false);
          }
          return;
        }

        setTimeout(tick, 0);
      };

      setTimeout(tick, 0);
    });
  }

  private startReadLoop(fd: number): void {
    const gen = this._generation;
    const buf = Buffer.alloc(4096);

    const doRead = () => {
      if (gen !== this._generation) return;

      fsRead(fd, buf, 0, buf.length, null, (err, bytesRead) => {
        if (gen !== this._generation) return;

        if (err) {
          log.warn(`RFCOMM read error for ${this._address}: ${err.message}`);
          this._connected = false;
          this.fd = -1;
          this.onDisconnect?.();
          return;
        }

        if (!bytesRead) {
          log.info(`RFCOMM read loop ended for ${this._address}`);
          this._connected = false;
          this.fd = -1;
          this.onDisconnect?.();
          return;
        }

        this.onData?.(Buffer.from(buf.subarray(0, bytesRead)));
        doRead();
      });
    };

    doRead();
  }

  write(data: Buffer | Uint8Array): void {
    if (this.fd < 0 || !this._connected) {
      throw new Error("Not connected");
    }
    writeSync(this.fd, data);
  }

  disconnect(): void {
    if (this.fd >= 0) {
      try {
        closeSync(this.fd);
      } catch {}
      this.fd = -1;
    }
    this._connected = false;
  }
}
