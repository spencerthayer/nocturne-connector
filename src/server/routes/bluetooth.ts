import { Elysia } from "elysia";
import type { BluetoothService } from "../services/bluetooth-service";

export function createBluetoothRoutes(bt: BluetoothService) {
  return new Elysia({ prefix: "/api/bluetooth" })
    .get("/status", async () => {
      const status = await bt.getStatus();
      return {
        ...status,
        initialized: bt.initialized,
        initError: bt.initError,
      };
    })
    .post("/power", async ({ body, set }) => {
      const { on } = body as { on: boolean };
      try {
        if (on) await bt.powerOn();
        else await bt.powerOff();
        return { success: true };
      } catch (err) {
        set.status = 500;
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
    .get("/devices", async () => {
      const devices = await bt.getDevices();
      return { devices };
    })
    .post("/scan", async ({ set }) => {
      if (!bt.initialized) {
        set.status = 503;
        return { success: false, error: bt.initError ?? "Bluetooth not initialized" };
      }
      try {
        await bt.startScan();
        return { success: true };
      } catch (err) {
        set.status = 500;
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
    .post("/stop-scan", async () => {
      await bt.stopScan();
      return { success: true };
    })
    .post("/pair/:address", async ({ params, set }) => {
      try {
        await bt.pair(params.address);
        return { success: true };
      } catch (err) {
        set.status = 500;
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
    .post("/connect/:address", async ({ params, query, set }) => {
      const channel = query?.channel ? Number(query.channel) : undefined;
      try {
        await bt.connect(params.address, channel);
        return { success: true };
      } catch (err) {
        set.status = 500;
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
    .post("/unpair/:address", async ({ params, set }) => {
      try {
        await bt.unpair(params.address);
        return { success: true };
      } catch (err) {
        set.status = 500;
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
    .post("/trust/:address", async ({ params, set }) => {
      try {
        await bt.trust(params.address);
        return { success: true };
      } catch (err) {
        set.status = 500;
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
    .get("/pairing-request", () => {
      const pin = bt.pendingPairingPin;
      return { pending: !!pin, request: pin };
    })
    .post("/pairing-confirm", () => {
      bt.confirmPairing();
      return { success: true };
    })
    .post("/pairing-reject", () => {
      bt.rejectPairing();
      return { success: true };
    })
    .get("/connections", () => {
      const conns = bt.getConnections();
      return {
        connections: Array.from(conns.entries()).map(([path, conn]) => ({
          devicePath: path,
          address: conn.address,
        })),
      };
    });
}
