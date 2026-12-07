import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { ApiError } from "./api";
import { startGoogleLogin, useAuth } from "./auth";

/** Every screen starts with a title and one plain sentence saying what the screen is for. */
export function PageHead({ title, what, back }: { title: string; what?: string; back?: { to: string; label: string } }) {
  return (
    <div className="page-head">
      {back && (
        <Link className="back" to={back.to}>
          ‹ {back.label}
        </Link>
      )}
      <h1>{title}</h1>
      {what && <p className="what">{what}</p>}
    </div>
  );
}

export function Loading({ text = "Loading…" }: { text?: string }) {
  return <p className="muted">{text}</p>;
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

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void }) => string };
  }
}

/** Turnstile bot check, shown only when the server has a site key. */
function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const render = () => ref.current && window.turnstile?.render(ref.current, { sitekey: siteKey, callback: onToken });
    if (window.turnstile) return void render();
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    s.async = true;
    s.onload = render;
    document.head.appendChild(s);
  }, [siteKey, onToken]);
  return <div ref={ref} />;
}

/** The one login screen: what happens, what we keep, one Google button. */
export function LoginSheet({ onClose, reason, returnTo }: { onClose: () => void; reason: string; returnTo?: string }) {
  const { config } = useAuth();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const needCaptcha = Boolean(config.turnstileSiteKey);

  async function go() {
    setBusy(true);
    setErr(null);
    try {
      await startGoogleLogin(returnTo ?? window.location.pathname, token ?? undefined);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Sheet title="Continue with Google" onClose={onClose}>
      <p>{reason}</p>
      <p className="muted">
        We use Google only to know it is you. Your plan and chats stay the same on every phone or computer you use. No password, no OTP.
      </p>
      {needCaptcha && <Turnstile siteKey={config.turnstileSiteKey!} onToken={setToken} />}
      <ErrorBox error={err} />
      <button className="btn big" disabled={busy || (needCaptcha && !token)} onClick={go}>
        {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      <p className="small muted">
        By continuing you agree to our <Link to="/privacy">privacy policy</Link>.
      </p>
    </Sheet>
  );
}
