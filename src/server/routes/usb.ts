import { Elysia } from "elysia";
import type { NocturneManager } from "../nocturne-manager";

export function createUsbRoutes(manager: NocturneManager) {
  return new Elysia({ prefix: "/api/usb" })
    .get("/status", () => manager.getUsbStatus())
    .get("/connections", () => {
      const status = manager.getUsbStatus();
      const connectionStatus = manager.getConnectionStatus();
      const tcpDevices = connectionStatus.devices.filter((d) =>
        d.id.startsWith("tcp:"),
      );
      return {
        connections: tcpDevices.map((d) => ({
          devicePath: d.id,
          address: status.address,
          deviceInfo: d.deviceInfo,
        })),
      };
    })
    .post("/connect", () => {
      const status = manager.getUsbStatus();
      if (status.connected) {
        return { success: true, message: "Already connected" };
      }
      manager.requestTcpReconnect();
      return { success: true, message: "TCP reconnect initiated" };
    });
}
