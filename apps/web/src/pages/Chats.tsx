import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ApiError, get, newClientId, post, type Message, type VendorCard } from "../api";
import { ConsentSheet } from "./Services";
import { useAuth } from "../auth";
import { formatWhen, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead } from "../ui";
import { Composer, savePending, STARTER_PROMPTS, takePending } from "../composer";
import { RichText } from "../richtext";
import { IconBack, IconCheck, IconPin, IconRetry, Mark } from "../icons";

type ChatItem = { chatKey: string; title: string; lastMessageAt: string | null };

/** One main chat for everyone; a service chat shows up once it has been used (or is open now). */
function visibleChats(all: ChatItem[], current: string) {
  return all.filter((c) => c.chatKey === "assistant" || c.lastMessageAt || c.chatKey === current);
}

export function ChatList() {
  return (
    <NeedsLogin reason="Log in with Google to chat with Vivaha. It is free.">
      <ChatListInner />
    </NeedsLogin>
  );
}

function ChatListInner() {
  const { data, error, reload } = useLoad<{ chats: ChatItem[] }>("/api/chats");
  return (
    <div className="page">
      <PageHead
        title="Chats"
        what="Start with Vivaha Assistant for anything. When you talk about one service, Vivaha offers to open that service's own chat, and it appears here."
      />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="list">
          {visibleChats(data.chats, "").map((c) => (
            <Link key={c.chatKey} to={`/chats/${c.chatKey}`} className="chev">
              <span className="stack" style={{ gap: 0 }}>
                <b>{c.title}</b>
                <span className="small muted">{c.lastMessageAt ? `Last message ${formatWhen(c.lastMessageAt)}` : "Not started"}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Ready-made answers, so families can reply with one tap. They are sent as normal messages. */
const QUICK: Record<string, string[]> = {
  assistant: [
    "We have not fixed the date yet",
    "Around 300 guests",
    "Around 500 guests",
    "Budget ₹5 to 10 lakh",
    "Traditional style",
    "Simple and elegant",
    "What should we book first?",
    "Show me vendors",
  ],
  service: ["Show me vendors", "Show me sample photos", "What should I ask the vendor?", "What affects the price?", "I want a quote"],
};

type Pending = { text: string; clientMsgId: string };

export function ChatScreen() {
  return (
    <NeedsLogin reason="Log in with Google to chat with Vivaha. It is free.">
      <ChatInner />
    </NeedsLogin>
  );
}

function ChatInner() {
  const { chatKey = "assistant" } = useParams();
  const { user, refresh } = useAuth();
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [chatList, setChatList] = useState<ChatItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState<Pending | null>(null);
  const [failed, setFailed] = useState<{ p: Pending; message: string; canRetry: boolean } | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [quoteFor, setQuoteFor] = useState<VendorCard | null>(null);
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [quoteDone, setQuoteDone] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const nav = useNavigate();
  const bottom = useRef<HTMLDivElement>(null);
  const pendingTaken = useRef(false);

  useEffect(() => {
    let live = true;
    setMsgs(null);
    setLoadErr(null);
    setFailed(null);
    setQuoteDone(null);
    pendingTaken.current = false;
    get<{ messages: Message[]; hasMore: boolean }>(`/api/chats/${chatKey}/messages`)
      .then((r) => live && (setMsgs(r.messages), setHasMore(r.hasMore)))
      .catch((e) => live && setLoadErr(e as ApiError));
    return () => {
      live = false;
    };
  }, [chatKey, reloadKey]);

  useEffect(() => {
    let live = true;
    get<{ chats: ChatItem[] }>("/api/chats")
      .then((r) => live && setChatList(r.chats))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [msgs?.length]);

  // A message typed on the landing or home screen is sent as soon as the chat has loaded.
  useEffect(() => {
    if (!msgs || pendingTaken.current || sending) return;
    pendingTaken.current = true;
    const t = takePending(chatKey);
    if (t) void send({ text: t, clientMsgId: newClientId() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs, chatKey]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: msgs && msgs.length > 0 ? "smooth" : "auto" });
  }, [msgs, sending, failed]);

  async function loadOlder() {
    if (!msgs?.length) return;
    setLoadingOlder(true);
    try {
      const r = await get<{ messages: Message[]; hasMore: boolean }>(`/api/chats/${chatKey}/messages?before=${msgs[0]!.id}`);
      setMsgs([...r.messages, ...msgs]);
      setHasMore(r.hasMore);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function send(p: Pending) {
    setSending(p);
    setFailed(null);
    try {
      const r = await post<{ message: Message; reply: Message }>(`/api/chats/${chatKey}/messages`, { text: p.text, clientMsgId: p.clientMsgId });
      setMsgs((m) => [...(m ?? []).filter((x) => x.id !== r.message.id), r.message, r.reply]);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === "paused") {
        // The notice above the message box explains the pause; no second error.
        void refresh();
        return;
      }
      // Busy/offline: the message is saved (or never left), so the same id can be retried safely.
      setFailed({ p, message: err.message, canRetry: ["ai_busy", "offline", "server_error", "slow_down"].includes(err.code) });
    } finally {
      setSending(null);
    }
  }

  function submit(t: string) {
    const clean = t.trim();
    if (!clean || sending) return;
    void send({ text: clean, clientMsgId: newClientId() });
  }

  const paused = user?.chatPausedUntil && new Date(user.chatPausedUntil) > new Date();
  const isService = chatKey.startsWith("service:");
  const quick = isService ? QUICK.service! : QUICK.assistant!;
  const title = chatList?.find((c) => c.chatKey === chatKey)?.title ?? (isService ? "Service chat" : "Vivaha Assistant");
  const topic = title.replace(/ chat$/, "");
  const empty = msgs?.length === 0 && !sending;

  return (
    <div className="chat-shell">
      <aside className="chat-side" aria-label="Your chats">
        <h2>Conversations</h2>
        {visibleChats(chatList ?? [], chatKey).map((c) => (
          <Link key={c.chatKey} to={`/chats/${c.chatKey}`} className={c.chatKey === chatKey ? "active" : undefined} aria-current={c.chatKey === chatKey ? "page" : undefined}>
            <span>{c.title}</span>
            <span className="when">{c.lastMessageAt ? formatWhen(c.lastMessageAt) : "Not started"}</span>
          </Link>
        ))}
      </aside>

      <div className="chat">
        <div className="chat-head">
          <Link className="iconbtn" to="/chats" aria-label="All chats">
            <IconBack />
          </Link>
          <span className="avatar">
            <Mark size={20} />
          </span>
          <div className="title">
            <b>{title}</b>
            <span>{isService ? "Remembers your details for this service" : "Remembers your whole wedding plan"}</span>
          </div>
          {isService && (
            <Link className="btn secondary small" to={`/services/${chatKey.slice(8)}`}>
              Service page
            </Link>
          )}
        </div>

        <div className="chat-msgs" aria-live="polite" aria-busy={Boolean(sending)}>
          <div className="chat-col">
            {loadErr && <ErrorBox error={loadErr} retry={() => setReloadKey((n) => n + 1)} />}
            {!msgs && !loadErr && <Loading text="Opening your chat…" />}
            {hasMore && (
              <button className="btn secondary small" style={{ alignSelf: "center" }} onClick={loadOlder} disabled={loadingOlder}>
                {loadingOlder ? "Loading…" : "Show older messages"}
              </button>
            )}
            {empty && (
              <div className="chat-empty">
                <div className="msg assistant">
                  <span className="avatar">
                    <Mark size={20} />
                  </span>
                  <div className="body">
                    <div className="msg-text">
                      {isService
                        ? `Vanakkam! Ask me anything about ${topic.toLowerCase()}: ideas, what to ask vendors, typical budgets, or vendors Vivaha trusts in Thanjavur.`
                        : "Vanakkam! I am Vivaha, your wedding planner for Thanjavur. Tell me about your wedding: the date (or just the month), how many guests, and your budget. Type in English, Tamil or Thanglish."}
                    </div>
                  </div>
                </div>
                {!isService && !paused && (
                  <div className="prompts" style={{ marginTop: 0, paddingLeft: 46 }}>
                    {STARTER_PROMPTS.map((p) => (
                      <button key={p} type="button" className="prompt" onClick={() => submit(p)}>
                        {p}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {msgs?.map((m, i) => (
              <MessageView
                key={m.id}
                m={m}
                switchOffer={
                  m.switchTo && i === msgs.length - 1 && !sending && !dismissed.has(m.id)
                    ? {
                        name: chatList?.find((c) => c.chatKey === `service:${m.switchTo}`)?.title ?? `${m.switchTo} chat`,
                        yes: () => {
                          // Carry the question over, so the service chat answers it straight away.
                          const q = [...msgs.slice(0, i)].reverse().find((x) => x.role === "user");
                          if (q) savePending(q.text, `service:${m.switchTo}`);
                          nav(`/chats/service:${m.switchTo}`);
                        },
                        no: () => setDismissed((d) => new Set(d).add(m.id)),
                      }
                    : undefined
                }
                requested={requested}
                onQuote={setQuoteFor}
                onRetry={
                  // A saved message the AI never answered (it was busy): offer to try again, same id, no duplicate.
                  m.role === "user" && (m.status === "busy" || m.status === "failed") && i === msgs.length - 1 && !sending && !failed && m.clientMsgId
                    ? () => send({ text: m.text, clientMsgId: m.clientMsgId! })
                    : undefined
                }
              />
            ))}
            {sending && (
              <>
                <div className="msg user">
                  <div className="body">
                    <div className="msg-text">{sending.text}</div>
                  </div>
                </div>
                <div className="msg assistant">
                  <span className="avatar">
                    <Mark size={20} />
                  </span>
                  <div className="typing" role="status" aria-label="Vivaha is replying">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              </>
            )}
            {failed && (
              <div className="error chat-fail" role="alert">
                <span>{failed.message}</span>
                {failed.canRetry && (
                  <button className="btn small secondary" onClick={() => send(failed.p)}>
                    <IconRetry size={16} /> Try again
                  </button>
                )}
              </div>
            )}
            {quoteDone && <div className="ok">{quoteDone}</div>}
            <div ref={bottom} />
          </div>
        </div>
        {quoteFor && (
          <ConsentSheet
            vendor={quoteFor}
            onClose={() => setQuoteFor(null)}
            onDone={(msg) => {
              setRequested((s) => new Set(s).add(quoteFor.id));
              setQuoteFor(null);
              setQuoteDone(msg);
            }}
          />
        )}

        <div className="chat-input">
          <div className="inner">
            {paused ? (
              <div className="notice">Chat is paused until {formatWhen(user!.chatPausedUntil)} because many messages came very fast. Please wait a few minutes.</div>
            ) : (
              <>
                {!empty && msgs && (
                  <div className="quick" aria-label="Quick replies">
                    {quick.map((q) => (
                      <button key={q} onClick={() => submit(q)} disabled={Boolean(sending)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                <Composer onSend={submit} busy={Boolean(sending)} disabled={!msgs} placeholder={isService ? `Ask about ${topic.toLowerCase()}…` : "Message Vivaha…"} />
                <p className="chat-hint">Vivaha can make mistakes. Prices and dates are confirmed by Vivaha staff and the vendor.</p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MessageView({
  m,
  requested,
  onQuote,
  onRetry,
  switchOffer,
}: {
  m: Message;
  requested: Set<string>;
  onQuote: (v: VendorCard) => void;
  onRetry?: () => void;
  switchOffer?: { name: string; yes: () => void; no: () => void };
}) {
  if (m.role === "user") {
    return (
      <div className="msg user">
        <div className="body">
          <div className="msg-text">{m.text}</div>
          <div className="meta">
            {formatWhen(m.createdAt)}
            {onRetry && (
              <>
                {" · Not answered yet. "}
                <button className="linklike" onClick={onRetry}>
                  Ask again
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={`msg ${m.role === "staff" ? "staff" : "assistant"}`}>
      <span className="avatar">
        <Mark size={20} />
      </span>
      <div className="body">
        {m.role === "staff" && <div className="small muted">Vivaha team</div>}
        <div className="msg-text">
          <RichText text={m.text} />
        </div>
        {switchOffer && (
          <div className="switch-offer">
            <button className="btn small" onClick={switchOffer.yes}>
              Yes, open {switchOffer.name}
            </button>
            <button className="btn small secondary" onClick={switchOffer.no}>
              No, stay here
            </button>
          </div>
        )}
        {m.vendors && m.vendors.length > 0 && (
          <div className="vendor-cards">
            {m.vendors.map((v) => (
              <VendorCardView key={v.id} v={v} onQuote={() => onQuote(v)} requested={requested.has(v.id)} />
            ))}
          </div>
        )}
        <div className="meta">{formatWhen(m.createdAt)}</div>
      </div>
    </div>
  );
}

/** A vendor the AI suggested: name, usual budget and sample photos. No phone number, ever. */
function VendorCardView({ v, onQuote, requested }: { v: VendorCard; onQuote: () => void; requested: boolean }) {
  return (
    <article className="vendor-card" aria-label={v.name}>
      {v.images.length > 0 ? (
        <div className="vendor-photos">
          {v.images.map((img) => (
            <img key={img.id} src={img.url} alt={img.caption ?? `${v.name} sample work`} loading="lazy" />
          ))}
        </div>
      ) : (
        <div className="vendor-nophoto">Sample photos coming soon</div>
      )}
      <div className="vendor-body">
        <div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
          <span className="vname">{v.name}</span>
          {v.isDemo && <span className="pill demo">Sample</span>}
        </div>
        <div className="vendor-meta">
          <span>{v.serviceName}</span>
          {v.area && (
            <>
              <span aria-hidden>·</span>
              <IconPin size={14} />
              <span>{v.area}</span>
            </>
          )}
        </div>
        {v.about && <p className="small muted" style={{ margin: 0 }}>{v.about}</p>}
        <div className="vendor-budget">
          {v.budgetRange ? (
            <>
              Usual budget <b>{v.budgetRange}</b>
            </>
          ) : (
            "Budget: ask for a quote"
          )}
        </div>
        {requested ? (
          <span className="ok small">
            <IconCheck size={14} /> Quote requested
          </span>
        ) : (
          <button className="btn small" onClick={onQuote}>
            Get a quote
          </button>
        )}
      </div>
    </article>
  );
}
