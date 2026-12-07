import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, post } from "../api";
import { useAuth } from "../auth";
import { formatWhen, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead } from "../ui";

type Note = { id: string; title: string; body: string | null; link: string | null; read: boolean; createdAt: string };

export function Notifications() {
  return (
    <NeedsLogin reason="Log in to see your updates.">
      <Inner />
    </NeedsLogin>
  );
}

function Inner() {
  const { data, error, reload } = useLoad<{ notifications: Note[] }>("/api/notifications");
  useEffect(() => {
    if (data?.notifications.some((n) => !n.read)) void post("/api/notifications/read", {});
  }, [data]);
  return (
    <div className="page">
      <PageHead title="Notifications" what="Updates from Vivaha staff: quotes, meetings and service status changes." />
      <PushSwitch />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : data.notifications.length === 0 ? (
        <p className="muted">No updates yet. When Vivaha staff has news for you, it shows here.</p>
      ) : (
        <div className="list">
          {data.notifications.map((n) => {
            const inner = (
              <span className="stack" style={{ gap: 0 }}>
                <b>
                  {!n.read && <span className="badge">new</span>} {n.title}
                </b>
                {n.body && <span>{n.body}</span>}
                <span className="small muted">{formatWhen(n.createdAt)}</span>
              </span>
            );
            return n.link ? (
              <Link key={n.id} to={n.link} className="chev">
                {inner}
              </Link>
            ) : (
              <div key={n.id}>{inner}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function b64ToBytes(b64: string) {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Turn phone notifications on or off for this device. */
export function PushSwitch() {
  const { config } = useAuth();
  const [state, setState] = useState<"unknown" | "on" | "off" | "blocked" | "unsupported">("unknown");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !config.vapidPublicKey) return setState("unsupported");
    if (Notification.permission === "denied") return setState("blocked");
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((s) => setState(s ? "on" : "off"));
  }, [config.vapidPublicKey]);

  async function turnOn() {
    setErr(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(config.vapidPublicKey!) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await post("/api/notifications/push", { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } });
      setState("on");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function turnOff() {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api("/api/notifications/push", "DELETE", { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe();
    }
    setState("off");
  }

  if (state === "unsupported" || state === "unknown") return null;
  return (
    <div className="card gold">
      {state === "on" && (
        <div className="row between">
          <span>🔔 Phone notifications are on for this device.</span>
          <button className="linklike" onClick={turnOff}>
            Turn off
          </button>
        </div>
      )}
      {state === "off" && (
        <>
          <p>Get a notification on this phone when a quote or meeting update comes in.</p>
          <button className="btn" onClick={turnOn}>
            Turn on notifications
          </button>
        </>
      )}
      {state === "blocked" && <p>Notifications are blocked in your browser settings. Allow them for this site to get updates.</p>}
      <ErrorBox error={err} />
    </div>
  );
}
