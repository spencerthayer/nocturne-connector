import { Elysia } from "elysia";
import type { AuthService } from "../services/auth-service";
import type { SetupStateService } from "../services/setup-state-service";

export function createAuthRoutes(authService: AuthService, setupStateService: SetupStateService) {
  return new Elysia({ prefix: "/api/auth" })
    .get("/status", () => ({
      ...authService.getStatus(),
      setupComplete: setupStateService.isComplete(),
    }));
}
