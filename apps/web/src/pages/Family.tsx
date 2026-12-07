import { Link, useParams } from "react-router";
import { formatDate, useLoad } from "../hooks";
import { ErrorBox, Loading } from "../ui";

type Shared = {
  brideName: string | null;
  groomName: string | null;
  weddingDate: string | null;
  daysLeft: number | null;
  plan: { title: string; dueDate: string | null; done: boolean }[];
};

/** Read-only page for family, opened from a WhatsApp link. No login. */
export function Family() {
  const { token = "" } = useParams();
  const { data, error } = useLoad<Shared>(`/api/share/${token}`);
  const names = data ? [data.brideName, data.groomName].filter(Boolean).join(" & ") : "";
  return (
    <div className="app" style={{ paddingBottom: 24 }}>
      <header className="topbar">
        <span className="brand">Vivaha</span>
        <span className="small">Family view</span>
      </header>
      <div className="page">
        {error && <ErrorBox error="This family link is not active. Ask the family for a new link." />}
        {!data && !error && <Loading />}
        {data && (
          <>
            <div className="card countdown">
              <h1>{names || "Wedding plan"}</h1>
              {data.daysLeft !== null && data.weddingDate?.length === 10 ? (
                <>
                  <div className="big">{data.daysLeft}</div>
                  <div>days to go · {formatDate(data.weddingDate)}</div>
                </>
              ) : data.weddingDate ? (
                <div>Wedding in {formatDate(data.weddingDate)}</div>
              ) : (
                <div className="muted">Date not fixed yet</div>
              )}
            </div>
            <p className="muted">This is a view-only page. Only the couple’s family can change the plan.</p>
            <div className="card">
              <h2>Wedding checklist</h2>
              {data.plan.length === 0 && <p className="muted">No tasks yet.</p>}
              {data.plan.map((t, i) => (
                <div key={i} className="row between">
                  <span style={t.done ? { textDecoration: "line-through", color: "var(--muted)" } : {}}>
                    <span aria-label={t.done ? "Done" : "To do"}>{t.done ? "✓" : "○"}</span> {t.title}
                  </span>
                  <span className="small muted">{t.dueDate ? formatDate(t.dueDate) : ""}</span>
                </div>
              ))}
            </div>
            <Link to="/" className="btn secondary">
              Plan your own wedding with Vivaha
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
