import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { ApiError } from "./api";
import { demoLogin, startGoogleLogin, useAuth } from "./auth";
import { IconBack } from "./icons";

/** Every screen starts with a title and one plain sentence saying what the screen is for. */
export function PageHead({ title, what, back }: { title: string; what?: string; back?: { to: string; label: string } }) {
  return (
    <div className="page-head">
      {back && (
        <Link className="back" to={back.to}>
          <IconBack size={16} /> {back.label}
        </Link>
      )}
      <h1>{title}</h1>
      {what && <p className="what">{what}</p>}
    </div>
  );
}

export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <p className="loading" role="status">
      <span className="spin" aria-hidden="true" />
      {text}
    </p>
  );
}

export function ErrorBox({ error, retry }: { error: ApiError | Error | string | null; retry?: () => void }) {
  if (!error) return null;
  // Not started yet: send them to the start screen instead of showing an error.
  if (error instanceof ApiError && error.code === "no_wedding") return <Navigate to="/start" replace />;
  return (
    <div className="error" role="alert">
      {typeof error === "string" ? error : error.message}{" "}
      {retry && (
        <button className="linklike" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  return <span className={`pill ${status}`}>{label}</span>;
}

export function Sheet({ children, onClose, title }: { children: ReactNode; onClose: () => void; title: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2>{title}</h2>
          <button className="linklike" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type TurnstileOpts = {
  sitekey: string;
  callback: (t: string) => void;
  "error-callback"?: (code: string) => boolean | void;
  "expired-callback"?: () => void;
  "timeout-callback"?: () => void;
  "refresh-expired"?: "auto" | "manual" | "never";
  retry?: "auto" | "never";
};
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: TurnstileOpts) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

let turnstileScript: Promise<void> | null = null;
/** Load Cloudflare's script once, however many times the sheet opens. */
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileScript) {
    turnstileScript = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        turnstileScript = null;
        reject(new Error("load"));
      };
      document.head.appendChild(s);
    });
  }
  return turnstileScript;
}

/**
 * Turnstile bot check, shown only when the server has a site key.
 * Tokens are single use and expire, so the parent gets null whenever the token stops being valid,
 * and bumping `resetKey` asks for a fresh check (after a failed login attempt).
 */
function Turnstile({ siteKey, onToken, resetKey }: { siteKey: string; onToken: (t: string | null) => void; resetKey: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let id: string | null = null;
    let gone = false;
    setProblem(null);
    onToken(null);
    loadTurnstile()
      .then(() => {
        if (gone || !ref.current || !window.turnstile) return;
        id = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          retry: "auto",
          "refresh-expired": "auto",
          callback: (t) => {
            setProblem(null);
            onToken(t);
          },
          "expired-callback": () => onToken(null),
          "timeout-callback": () => {
            onToken(null);
            setProblem("The check timed out.");
          },
          "error-callback": () => {
            onToken(null);
            setProblem("The safety check could not finish on this browser.");
            return true;
          },
        });
      })
      .catch(() => !gone && setProblem("The safety check could not load. Check your internet connection."));
    return () => {
      gone = true;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [siteKey, onToken, resetKey, attempt]);
  return (
    <div className="turnstile">
      <div ref={ref} />
      {problem && (
        <p className="small error-text">
          {problem}{" "}
          <button type="button" className="linklike" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

/** The one login screen: what happens, what we keep, one Google button. */
export function LoginSheet({ onClose, reason, returnTo }: { onClose: () => void; reason: string; returnTo?: string }) {
  const { config } = useAuth();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const needCaptcha = Boolean(config.turnstileSiteKey);
  const [realLogin, setRealLogin] = useState(false);
  const [checkRound, setCheckRound] = useState(0);

  async function go() {
    setBusy(true);
    setErr(null);
    try {
      await startGoogleLogin(returnTo ?? window.location.pathname, token ?? undefined);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      // The token was used up by the failed attempt: get a fresh one.
      if (needCaptcha) setCheckRound((n) => n + 1);
    }
  }

  if (config.demoMode && !realLogin) {
    return <DemoLoginSheet onClose={onClose} onRealLogin={config.turnstileSiteKey ? () => setRealLogin(true) : undefined} />;
  }
  return (
    <Sheet title="Continue with Google" onClose={onClose}>
      <p>{reason}</p>
      <p className="muted">
        We use Google only to know it is you. Your plan and chats stay the same on every phone or computer you use. No password, no OTP.
      </p>
      {needCaptcha && <Turnstile siteKey={config.turnstileSiteKey!} onToken={setToken} resetKey={checkRound} />}
      <ErrorBox error={err} />
      <button className="btn big" disabled={busy || (needCaptcha && !token)} onClick={go}>
        {busy ? "Opening Google…" : needCaptcha && !token ? "Waiting for the safety check…" : "Continue with Google"}
      </button>
      <p className="small muted">
        By continuing you agree to our <Link to="/privacy">privacy policy</Link>.
      </p>
    </Sheet>
  );
}

function DemoLoginSheet({ onClose, onRealLogin }: { onClose: () => void; onRealLogin?: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go(as: "family" | "admin") {
    setBusy(true);
    setErr(null);
    try {
      await demoLogin(code, as);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Sheet title="Preview login" onClose={onClose}>
      <p>
        This is a <b>preview</b> of Vivaha with example data. Chat replies are sample replies until the AI key is added.
      </p>
      <label className="field">
        Preview passcode
        <input type="text" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <ErrorBox error={err} />
      <button className="btn big" disabled={!code || busy} onClick={() => go("family")}>
        Enter as a family (Priya &amp; Karthik)
      </button>
      <button className="btn secondary" disabled={!code || busy} onClick={() => go("admin")}>
        Enter as Vivaha admin
      </button>
      {onRealLogin && (
        <>
          <p className="small muted">Or test the real login, the way families will sign in:</p>
          <button className="btn secondary" onClick={onRealLogin}>
            Use my real Google account
          </button>
        </>
      )}
    </Sheet>
  );
}

/** A thin bar on every screen while preview mode is on, with a way to start the example over. */
export function DemoBar() {
  const { config, user } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!config.demoMode) return null;
  async function reset() {
    if (!window.confirm("Start the demo over? All changes to the example family are undone.")) return;
    setBusy(true);
    await fetch("/api/demo/reset", { method: "POST", credentials: "same-origin" }).catch(() => {});
    window.location.href = "/";
  }
  return (
    <div className="demo-bar">
      <span>
        <b>Preview mode</b>: example data, sample chat replies.
      </span>
      {user && (
        <>
          <button className="linklike" style={{ color: "inherit" }} disabled={busy} onClick={reset}>
            Reset demo
          </button>
          <button
            className="linklike"
            style={{ color: "inherit" }}
            onClick={async () => {
              await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" }).catch(() => {});
              window.location.href = "/";
            }}
          >
            Switch user
          </button>
        </>
      )}
    </div>
  );
}
