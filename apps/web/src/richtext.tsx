import { Fragment, type ReactNode } from "react";

/**
 * Shows an AI reply with the little formatting models use: **bold**, bullet lines and
 * numbered lines. Built from React elements (never HTML), so a reply can't inject markup.
 */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className="rt-list">
        {list.items.map((it, i) => (
          <li key={i}>{inline(it)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
    if (bullet || num) {
      const ordered = Boolean(num);
      if (list && list.ordered !== ordered) flush();
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet ?? num)![1]!);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const heading = /^\s*#{1,4}\s+(.*)$/.exec(line);
    blocks.push(
      <p key={blocks.length} className={heading ? "rt-head" : undefined}>
        {inline(heading ? heading[1]! : line)}
      </p>,
    );
  }
  flush();
  return <div className="rt">{blocks}</div>;
}

function inline(s: string): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
  return parts.map((p, i) =>
    /^(\*\*|__).+\1$/.test(p) ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p.replace(/(^|\s)\*([^*\s][^*]*)\*(?=\s|$|[.,!?])/g, "$1$2")}</Fragment>,
  );
}
