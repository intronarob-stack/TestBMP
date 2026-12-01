/**
 * Rendering minimale di markdown "sicuro" per testi di domande/opzioni/spiegazioni:
 *  - blocchi ```lang ... ``` → <pre><code>
 *  - `codice inline` → <code>
 *  - il resto è testo semplice (newline preservate).
 * Nessun HTML grezzo: niente dangerouslySetInnerHTML, zero rischio XSS.
 */

type Block = { type: "text"; content: string } | { type: "code"; content: string };

function splitCodeBlocks(text: string): Block[] {
  const out: Block[] = [];
  const re = /```\w*\n?([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: "text", content: text.slice(last, m.index) });
    out.push({ type: "code", content: m[1].replace(/\n$/, "") });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ type: "text", content: text.slice(last) });
  return out;
}

function renderInline(text: string, keyPrefix: string) {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 1 ? (
      <code key={`${keyPrefix}-${i}`} className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.9em] font-normal text-neutral-800">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

export function RichText({ text }: { text: string }) {
  return (
    <>
      {splitCodeBlocks(text).map((b, i) =>
        b.type === "code" ? (
          <pre
            key={i}
            className="mt-3 overflow-x-auto rounded-md bg-neutral-900 px-4 py-3 font-mono text-[13px] leading-relaxed font-normal text-neutral-100"
          >
            <code>{b.content}</code>
          </pre>
        ) : (
          b.content && (
            <span key={i} className="whitespace-pre-wrap">
              {renderInline(b.content, String(i))}
            </span>
          )
        ),
      )}
    </>
  );
}
