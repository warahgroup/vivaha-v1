import { useEffect, useRef, useState } from "react";
import { IconSend } from "./icons";

/** The suggested first messages, shown on the landing page, the home screen and an empty chat. */
export const STARTER_PROMPTS = [
  "Help me plan my wedding.",
  "Find wedding decorators.",
  "Show catering options.",
  "Find wedding photographers.",
  "Help me choose a wedding hall.",
  "I have a wedding budget. Suggest options.",
];

const PENDING_KEY = "vivaha.pendingMessage";
const PENDING_MAX_AGE_MS = 30 * 60_000;

/**
 * A message typed before login. Kept on this device only, for up to 30 minutes,
 * so it survives the trip to Google and back, and is sent once chat opens.
 */
export function savePending(text: string, chatKey = "assistant") {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ text, chatKey, at: Date.now() }));
  } catch {
    /* private mode: the family just types it again */
  }
}

/** The chat a waiting message is for (without taking it), or null. */
export function pendingChatKey(): string | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { at?: number; chatKey?: string };
    return p.at && Date.now() - p.at < PENDING_MAX_AGE_MS && p.chatKey && /^(assistant|service:[a-z][a-z0-9_]{1,39})$/.test(p.chatKey) ? p.chatKey : null;
  } catch {
    return null;
  }
}

export function takePending(chatKey: string): string | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { text?: string; chatKey?: string; at?: number };
    if (p.chatKey !== chatKey) return null;
    localStorage.removeItem(PENDING_KEY);
    if (!p.text || !p.at || Date.now() - p.at > PENDING_MAX_AGE_MS) return null;
    return p.text;
  } catch {
    return null;
  }
}

/** A message box that grows with the text. Enter sends on a computer; on a phone Enter makes a new line. */
export function Composer({
  onSend,
  disabled,
  placeholder = "Tell Vivaha about your wedding…",
  autoFocus,
  busy,
}: {
  onSend: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  busy?: boolean;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  function submit() {
    const clean = text.trim();
    if (!clean || disabled || busy) return;
    setText("");
    onSend(clean);
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="sr-only" htmlFor="vivaha-message">
        Your message
      </label>
      <textarea
        id="vivaha-message"
        ref={ref}
        placeholder={placeholder}
        value={text}
        maxLength={2000}
        rows={1}
        disabled={disabled}
        autoFocus={autoFocus}
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button className="send" type="submit" aria-label="Send message" disabled={disabled || busy || !text.trim()}>
        <IconSend size={20} />
      </button>
    </form>
  );
}
