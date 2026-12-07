import { Link, NavLink, Route, Routes } from "react-router";
import { post } from "../api";
import { useAuth } from "../auth";
import { formatWhen, useLoad } from "../hooks";
import { DemoBar, ErrorBox, Loading, LoginSheet, PageHead } from "../ui";
import { useState } from "react";
import { CustomerDetail, Customers } from "./Customers";
import { Leads, Meetings } from "./Leads";
import { Images, LearnEditor, LearnList, Vendors } from "./Catalog";

const NAV = [
  { to: "/admin", label: "Inbox", end: true },
  { to: "/admin/customers", label: "Customers" },
  { to: "/admin/leads", label: "Leads" },
  { to: "/admin/meetings", label: "Meetings" },
  { to: "/admin/vendors", label: "Vendors" },
  { to: "/admin/learn", label: "Learn" },
  { to: "/admin/images", label: "Images" },
  { to: "/admin/audit", label: "Change log" },
];

export default function Admin() {
  const { user, loading } = useAuth();
  const [login, setLogin] = useState(false);
  if (loading) return <Loading />;
  if (!user || user.role !== "admin") {
    return (
      <div className="app">
        <div className="page">
          <h1>Admins only</h1>
          <p>This page is for Vivaha staff. Log in with an admin account.</p>
          <button className="btn" onClick={() => setLogin(true)}>
            Log in
          </button>
          <Link className="btn secondary" to="/">
            Go to Home
          </Link>
          {login && <LoginSheet reason="Log in with your admin account." onClose={() => setLogin(false)} returnTo="/admin" />}
        </div>
      </div>
    );
  }
  return (
    <div className="admin">
      <div className="app" style={{ maxWidth: 1100, paddingBottom: 24 }}>
        <header className="topbar">
          <Link className="brand" to="/admin">
            Vivaha Admin
          </Link>
          <span className="spacer" />
          <Link to="/">Open app</Link>
        </header>
        <DemoBar />
        <nav className="admin-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <Routes>
          <Route index element={<Inbox />} />
          <Route path="customers" element={<Customers />} />
          <Route path="customers/:userId" element={<CustomerDetail />} />
          <Route path="leads" element={<Leads />} />
          <Route path="meetings" element={<Meetings />} />
          <Route path="vendors" element={<Vendors />} />
          <Route path="learn" element={<LearnList />} />
          <Route path="learn/:slug" element={<LearnEditor />} />
          <Route path="images" element={<Images />} />
          <Route path="audit" element={<Audit />} />
        </Routes>
      </div>
    </div>
  );
}

const ALERT_TEXT: Record<string, string> = {
  new_lead: "New quote request",
  meeting_request: "Meeting request",
  spam_pause: "Chat paused (spam rules)",
  wrong_fact_flag: "User says a detail is wrong",
  ai_failure: "AI replies failing",
  extract_failure: "Memory saving failed",
  job_failure: "Background job failed",
  backup_failure: "Backup failed",
  delete_request: "User asked to delete data",
};

type Alert = { id: string; type: string; detail: string | null; userId: string | null; createdAt: string };

function Inbox() {
  const { data, error, reload } = useLoad<{ items: Alert[]; openCount: number }>("/api/admin/inbox");
  async function done(id: string) {
    await post(`/api/admin/inbox/${id}/done`);
    void reload();
  }
  return (
    <div className="page">
      <PageHead title="Inbox" what="Things that need staff attention, oldest first. Mark each one done when handled." />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <div className="ok">All clear. Nothing waiting.</div>
      ) : (
        <div className="list">
          {data.items.map((a) => (
            <div key={a.id}>
              <span className="stack" style={{ gap: 0 }}>
                <b>{ALERT_TEXT[a.type] ?? a.type}</b>
                {a.detail && <span>{a.detail}</span>}
                <span className="small muted">
                  {formatWhen(a.createdAt)}
                  {a.userId && (
                    <>
                      {" · "}
                      <Link to={`/admin/customers/${a.userId}`}>Open customer</Link>
                    </>
                  )}
                  {a.type === "new_lead" && (
                    <>
                      {" · "}
                      <Link to="/admin/leads">Leads</Link>
                    </>
                  )}
                  {a.type === "meeting_request" && (
                    <>
                      {" · "}
                      <Link to="/admin/meetings">Meetings</Link>
                    </>
                  )}
                </span>
              </span>
              <button className="btn small secondary" onClick={() => done(a.id)}>
                Done
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Audit() {
  const { data, error, reload } = useLoad<{ entries: { id: string; actorId: string; action: string; entity: string; entityId: string; beforeJson: string | null; afterJson: string | null; createdAt: string }[] }>(
    "/api/admin/audit",
  );
  return (
    <div className="page">
      <PageHead title="Change log" what="Every change made by staff (and system jobs), newest first. Nothing here can be edited." />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>What</th>
                <th>Before → After</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id}>
                  <td>{formatWhen(e.createdAt)}</td>
                  <td>{e.action}</td>
                  <td>
                    {e.entity}
                    <br />
                    <span className="small muted">{e.entityId}</span>
                  </td>
                  <td className="small">
                    {e.beforeJson && <pre className="json">{e.beforeJson}</pre>}
                    {e.afterJson && <pre className="json">{e.afterJson}</pre>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
