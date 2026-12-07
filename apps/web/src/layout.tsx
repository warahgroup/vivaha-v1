import { useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "./auth";
import { DemoBar, LoginSheet, Loading } from "./ui";

/** Four tabs only, each with an icon AND a word, so nobody has to guess. */
const TABS = [
  { to: "/", label: "Home", ic: "🏠", end: true },
  { to: "/chats", label: "Chats", ic: "💬" },
  { to: "/plan", label: "Plan", ic: "✅" },
  { to: "/more", label: "More", ic: "☰" },
];

export function Layout() {
  const { user } = useAuth();
  const loc = useLocation();
  const inChat = /^\/chats\/.+/.test(loc.pathname);
  return (
    <div className="app">
      <header className="topbar">
        <Link className="brand" to="/">
          Vivaha
        </Link>
        <span className="small" style={{ opacity: 0.8 }}>
          Thanjavur wedding planner
        </span>
        <span className="spacer" />
        {user && (
          <Link to="/notifications" aria-label="Notifications">
            🔔
          </Link>
        )}
      </header>
      <DemoBar />
      <Outlet />
      {!inChat && (
        <div className="bottomnav">
          <nav>
            {TABS.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end}>
                <span className="ic" aria-hidden>
                  {t.ic}
                </span>
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>
      )}
    </div>
  );
}

/**
 * Wrap screens that need an account. Guests see why and one button;
 * logged-in users who have not accepted privacy terms go to /start first.
 */
export function NeedsLogin({ children, reason }: { children: ReactNode; reason: string }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  if (loading) return <div className="page"><Loading /></div>;
  if (!user) {
    return (
      <div className="page">
        <div className="card gold">
          <h2>Please log in first</h2>
          <p>{reason}</p>
          <button className="btn" onClick={() => setOpen(true)}>
            Continue with Google
          </button>
        </div>
        {open && <LoginSheet reason={reason} onClose={() => setOpen(false)} returnTo={loc.pathname} />}
      </div>
    );
  }
  if (user.status === "blocked") {
    return (
      <div className="page">
        <div className="card danger">
          <h2>Your account is paused</h2>
          <p>Vivaha staff has paused this account. If you think this is a mistake, please contact Vivaha.</p>
        </div>
      </div>
    );
  }
  if (!user.consentGiven && loc.pathname !== "/start") return <Navigate to={`/start?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return <>{children}</>;
}
