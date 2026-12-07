import { useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { LoginSheet, PageHead } from "../ui";
import { IconBell, IconBook, IconChat, IconLock, IconMemory, IconPhone, IconTag, IconTool, IconUser } from "../icons";

const ITEMS = [
  { to: "/services", ic: IconTag, label: "Services", what: "Guide, your quote requests and status for each service" },
  { to: "/learn", ic: IconBook, label: "Learn", what: "Guides: prices, how to book, common questions" },
  { to: "/notifications", ic: IconBell, label: "Notifications", what: "Updates from Vivaha staff" },
  { to: "/contacts", ic: IconPhone, label: "Emergency contacts", what: "Important people for the wedding days" },
  { to: "/my-details", ic: IconMemory, label: "My wedding details", what: "What Vivaha remembers about your wedding" },
  { to: "/expert", ic: IconChat, label: "Talk to an expert", what: "A Vivaha person calls you" },
  { to: "/profile", ic: IconUser, label: "Profile", what: "Wedding date, names, phone, delete data" },
  { to: "/privacy", ic: IconLock, label: "Privacy policy", what: "What we keep and why" },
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
              <span className="list-ic">
                <i.ic size={18} />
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
            <span className="row" style={{ flexWrap: "nowrap" }}>
              <span className="list-ic">
                <IconTool size={18} />
              </span>
              <b>Admin panel</b>
            </span>
          </a>
        )}
      </div>
      {login && <LoginSheet reason="Log in to start planning. It is free." onClose={() => setLogin(false)} returnTo="/start" />}
    </div>
  );
}
