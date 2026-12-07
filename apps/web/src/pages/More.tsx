import { useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { LoginSheet, PageHead } from "../ui";

const ITEMS = [
  { to: "/services", ic: "🧾", label: "Services", what: "Vendors, quotes and status for each service" },
  { to: "/learn", ic: "📖", label: "Learn", what: "Guides: prices, how to book, common questions" },
  { to: "/notifications", ic: "🔔", label: "Notifications", what: "Updates from Vivaha staff" },
  { to: "/contacts", ic: "📞", label: "Emergency contacts", what: "Important people for the wedding days" },
  { to: "/my-details", ic: "🧠", label: "My wedding details", what: "What Vivaha remembers about your wedding" },
  { to: "/expert", ic: "🙋", label: "Talk to an expert", what: "A Vivaha person calls you" },
  { to: "/profile", ic: "👤", label: "Profile", what: "Wedding date, names, phone, delete data" },
  { to: "/privacy", ic: "🔒", label: "Privacy policy", what: "What we keep and why" },
];

export function More() {
  const { user } = useAuth();
  const [login, setLogin] = useState(false);
  return (
    <div className="page">
      <PageHead title="More" />
      {!user && (
        <div className="card gold">
          <p>Log in to save your plan and chat with Vivaha.</p>
          <button className="btn" onClick={() => setLogin(true)}>
            Continue with Google
          </button>
        </div>
      )}
      <div className="list">
        {ITEMS.map((i) => (
          <Link key={i.to} to={i.to} className="chev">
            <span className="row" style={{ flexWrap: "nowrap" }}>
              <span aria-hidden style={{ fontSize: "1.3rem" }}>
                {i.ic}
              </span>
              <span className="stack" style={{ gap: 0 }}>
                <b>{i.label}</b>
                <span className="small muted">{i.what}</span>
              </span>
            </span>
          </Link>
        ))}
        {user?.role === "admin" && (
          <a href="/admin" className="chev">
            <b>🛠 Admin panel</b>
          </a>
        )}
      </div>
      {login && <LoginSheet reason="Log in to start planning. It is free." onClose={() => setLogin(false)} returnTo="/start" />}
    </div>
  );
}
