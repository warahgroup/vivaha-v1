import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, get, post, type User } from "./api";

type Config = { vapidPublicKey: string | null; turnstileSiteKey: string | null; photosEnabled: boolean; demoMode: boolean };

type AuthState = {
  user: User | null;
  loading: boolean;
  config: Config;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<Config>({ vapidPublicKey: null, turnstileSiteKey: null, photosEnabled: true, demoMode: false });

  const refresh = useCallback(async () => {
    try {
      const r = await get<{ user: User }>("/api/me");
      setUser(r.user);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    get<Config>("/api/config").then(setConfig).catch(() => {});
  }, [refresh]);

  const logout = useCallback(async () => {
    await post("/api/auth/sign-out").catch(() => {});
    setUser(null);
    window.location.href = "/";
  }, []);

  return <Ctx.Provider value={{ user, loading, config, refresh, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

/** Start Google login. `returnTo` is where the user lands afterwards. */
const LOGIN_ERRORS: Record<string, string> = {
  MISSING_RESPONSE: "Please finish the safety check above first.",
  VERIFICATION_FAILED: "The safety check did not pass. It has been reset: please tick it again.",
  TOO_MANY_REQUESTS: "Too many tries. Please wait a minute and try again.",
};

export async function startGoogleLogin(returnTo: string, captchaToken?: string) {
  const r = await fetch("/api/auth/sign-in/social", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(captchaToken ? { "x-captcha-response": captchaToken } : {}) },
    body: JSON.stringify({ provider: "google", callbackURL: returnTo, errorCallbackURL: "/?login=failed" }),
  });
  const data = (await r.json().catch(() => ({}))) as { url?: string; message?: string; code?: string };
  if (!r.ok || !data.url) throw new Error(LOGIN_ERRORS[data.code ?? ""] ?? "Google login did not start. Please try again.");
  window.location.href = data.url;
}

/** Preview mode only: enter as the demo family or demo admin with the passcode. */
export async function demoLogin(passcode: string, as: "family" | "admin") {
  const r = await post<{ next: string }>("/api/demo/login", { passcode, as });
  window.location.href = r.next;
}
