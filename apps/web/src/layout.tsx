import { useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "./auth";
import { DemoBar, LoginSheet, Loading } from "./ui";
import { IconBell, IconChat, IconHome, IconMenu, IconPlan, Mark } from "./icons";

/** Four tabs, each with a drawn icon AND a word, so nobody has to guess. Chat is the one that stands out. */
const TABS = [
  { to: "/", label: "Home", Ic: IconHome, end: true },
  { to: "/chats/assistant", label: "Chat", Ic: IconChat, chat: true },
  { to: "/plan", label: "Plan", Ic: IconPlan },
  { to: "/more", label: "More", Ic: IconMenu },
];

export function Layout() {
  const { user } = useAuth();
  const loc = useLocation();
  const inChat = /^\/chats\/.+/.test(loc.pathname);
  return (
    <div className={`app${inChat ? " no-nav" : ""}`}>
      <header className="topbar">
        <Link className="brand" to="/" aria-label="Vivaha home">
          <Mark size={26} />
          <span className="stack" style={{ gap: 0 }}>
            <span className="word">Vivaha</span>
          </span>
          <span className="place">Thanjavur</span>
        </Link>
        <span className="spacer" />
        <nav className="topnav" aria-label="Main">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end}>
              {t.label}
            </NavLink>
          ))}
          <NavLink to="/learn">Guides</NavLink>
        </nav>
        {user ? (
          <Link className="iconbtn" to="/notifications" aria-label="Notifications">
            <IconBell />
          </Link>
        ) : null}
      </header>
      <DemoBar />
      <Outlet />
      {!inChat && (
        <div className="bottomnav">
          <nav aria-label="Main">
            {TABS.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end} className={t.chat ? "chat-tab" : undefined}>
                <span className="ic">
                  <t.Ic size={22} />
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
