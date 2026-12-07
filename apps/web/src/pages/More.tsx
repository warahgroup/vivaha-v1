import { useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { useLoad } from "../hooks";
import { LoginSheet, PageHead } from "../ui";
import { IconBell, IconBook, IconChat, IconLock, IconMemory, IconPhone, IconTag, IconTool, IconUser } from "../icons";

const ITEMS = [
  { to: "/learn", ic: IconBook, label: "Wedding guides", what: "Photos, usual prices, how to book, and questions to ask Vivaha" },
  { to: "/services", ic: IconTag, label: "Services", what: "Your quote requests and status for each service" },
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
  const { data: guides } = useLoad<{ articles: { serviceSlug: string; serviceName: string; cover: { url: string; credit: string | null } | null }[] }>("/api/learn");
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
      <section className="stack" aria-labelledby="guides">
        <div className="row between">
          <h2 id="guides">Wedding guides</h2>
          <Link to="/learn" className="small">
            All guides
          </Link>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Learn what each service involves and what it usually costs, then ask Vivaha your questions.
        </p>
        <div className="tiles" style={{ marginTop: 4 }}>
          {(guides?.articles ?? []).map((a) => (
            <Link key={a.serviceSlug} to={`/learn/${a.serviceSlug}`} className={`tile${a.cover ? "" : " noimg"}`}>
              {a.cover && <img src={a.cover.url} alt="" loading="lazy" />}
              <span className="name">{a.serviceName}</span>
              {a.cover?.credit && <span className="credit">{a.cover.credit}</span>}
            </Link>
          ))}
        </div>
      </section>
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
