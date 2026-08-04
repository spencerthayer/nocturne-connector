import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { get } from "../api";

interface AuthState {
  authenticated: boolean;
  loading: boolean;
  setupComplete: boolean;
}

interface AuthContextValue extends AuthState {
  refresh: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue>({
  authenticated: true,
  loading: true,
  setupComplete: false,
  refresh: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function useAuthProvider(): AuthContextValue {
  const [state, setState] = useState<AuthState>({
    authenticated: true,
    loading: true,
    setupComplete: false,
  });

  const refresh = useCallback(async () => {
    try {
      const status = await get("/api/auth/status");
      setState({
        authenticated: true,
        loading: false,
        setupComplete: !!status.setupComplete,
      });
    } catch {
      setState({
        authenticated: true,
        loading: false,
        setupComplete: false,
      });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { ...state, refresh };
}
