import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import type { Server } from "bun";
import { PORT } from "./config";
import { createLogger } from "./utils/logger";
import { waitForClockSync } from "./utils/readiness";
import { NocturneManager } from "./nocturne-manager";
import { infoRoutes } from "./routes/info";
import { powerRoutes } from "./routes/power";
import { createAuthRoutes } from "./routes/auth";
import { createSetupRoutes } from "./routes/setup";
import { createSpotifyRoutes } from "./routes/spotify";
import { createBluetoothRoutes } from "./routes/bluetooth";
import { createUsbRoutes } from "./routes/usb";
import { createDeviceRoutes } from "./routes/device";
import { createOtaRoutes } from "./routes/ota";
import { existsSync } from "fs";

const log = createLogger("Server");

process.on("unhandledRejection", (reason) => {
  const detail =
    reason instanceof Error ? reason.stack ?? reason.message : String(reason);
  log.error(`Unhandled promise rejection (continuing): ${detail}`);
});

process.on("uncaughtException", (err) => {
  const detail = err instanceof Error ? err.stack ?? err.message : String(err);
  log.error(`Uncaught exception (continuing): ${detail}`);
});

const WS_TOPIC = "events";
let serverRef: Server<unknown> | null = null;
let wsClientCount = 0;

function broadcast(type: string, data: any): void {
  if (!serverRef) return;
  const msg = JSON.stringify({ type: "event", topic: type, data });
  serverRef.publish(WS_TOPIC, msg);
}

function resolveLocalTimezone(): void {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      process.env.TZ = tz;
      log.info(`Timezone resolved locally: ${tz}`);
    }
  } catch (err) {
    log.warn(`Local timezone resolution failed (non-fatal): ${err}`);
  }
}

async function main() {
  log.info("Starting Nocturne Connector...");

  const manager = new NocturneManager();
  manager.setWSBroadcast(broadcast);
  await manager.initializeOffline();

  const app = new Elysia()
    .use(cors())
    .use(infoRoutes)
    .use(powerRoutes)
    .use(createAuthRoutes(manager.authService, manager.setupStateService))
    .use(createSetupRoutes(manager.setupStateService))
    .use(createSpotifyRoutes(manager.spotifyService))
    .use(createBluetoothRoutes(manager.bluetoothService))
    .use(createUsbRoutes(manager))
    .use(createDeviceRoutes(manager))
    .use(createOtaRoutes(manager.otaService))
    .ws("/ws", {
      open(ws) {
        ws.subscribe(WS_TOPIC);
        wsClientCount++;
        log.info(`WebSocket client connected (${wsClientCount} total)`);
      },
      message(ws, message) {
        try {
          const msg = typeof message === "string" ? JSON.parse(message) : message;
          if (msg.type === "request" && msg.method) {
            manager
              .onCall(msg.id || "ws", msg.method, msg.params || {})
              .then((response) => {
                ws.send(
                  JSON.stringify({
                    type: "response",
                    id: msg.id,
                    ...(response.error
                      ? { error: response.error }
                      : { result: response.result }),
                  })
                );
              })
              .catch((err: any) => {
                ws.send(
                  JSON.stringify({
                    type: "response",
                    id: msg.id,
                    error: err.message,
                  })
                );
              });
          }
        } catch {
        }
      },
      close() {
        wsClientCount = Math.max(0, wsClientCount - 1);
        log.info(`WebSocket client disconnected (${wsClientCount} remaining)`);
      },
    });

  const staticDir = new URL("../dist/client", import.meta.url).pathname;
  log.info(`Static file directory: ${staticDir} (exists: ${existsSync(staticDir)})`);
  if (existsSync(staticDir)) {
    const mimeTypes: Record<string, string> = {
      ".html": "text/html",
      ".js": "application/javascript",
      ".mjs": "application/javascript",
      ".css": "text/css",
      ".json": "application/json",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".svg": "image/svg+xml",
      ".ico": "image/x-icon",
      ".woff": "font/woff",
      ".woff2": "font/woff2",
    };

    const getMime = (path: string): string => {
      const ext = path.substring(path.lastIndexOf("."));
      return mimeTypes[ext] || "application/octet-stream";
    };

    app.get("/assets/*", ({ params }) => {
      const filePath = `${staticDir}/assets/${params["*"]}`;
      const file = Bun.file(filePath);
      return new Response(file, {
        headers: { "content-type": getMime(filePath) },
      });
    });

    app.get("*", ({ path }) => {
      if (path.startsWith("/api/") || path === "/ws") return;
      return new Response(Bun.file(`${staticDir}/index.html`), {
        headers: { "content-type": "text/html" },
      });
    });
  }

  app.listen(PORT);
  serverRef = app.server ?? null;
  log.info(`Server listening on http://0.0.0.0:${PORT}`);
  void runOnlineInit(manager);
}

async function runOnlineInit(manager: NocturneManager): Promise<void> {
  try {
    await waitForClockSync();
  } catch (err) {
    log.warn(`Clock sync timed out or failed (proceeding anyway): ${err}`);
  }

  resolveLocalTimezone();

  try {
    await manager.initializeOnline();
  } catch (err) {
    log.error(`Auth restore failed after readiness gate: ${err}`);
  }
}

main().catch((err) => {
  log.error(`Fatal error: ${err}`);
  process.exit(1);
});
