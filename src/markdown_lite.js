// Turns a job result written in Markdown into simple, safe HTML: headings, bold, italics, `code`,
// fenced code blocks, bullet and numbered lists, quotes and paragraphs. Everything is escaped first,
// so the result can never add tags, scripts or links of its own. Used by the To review cards.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Inline marks on one escaped line: `code` first (its inside is left alone), then **bold** and *italic* (never __x__: file names like __init__ stay as written). */
function inline(line) {
  return esc(line).split(/(`[^`]+`)/).map((part, i) => {
    if (i % 2) return `<code>${part.slice(1, -1)}</code>`;
    return part
      // no lookbehind: older iPhones (Safari before 16.4) cannot even load a file that uses it
      .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "<b>$1</b>")
      .replace(/(^|[\s(])\*([^\s*](?:[^*]*?[^\s*])?)\*(?=$|[\s).,:;!?])/g, "$1<i>$2</i>");
  }).join("");
}

/** Whether a result reads as Markdown prose. Diffs, logs and plain text are better left exactly as written. */
export function looksLikeMarkdown(text) {
  const t = String(text ?? ""), prose = t.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1\s*$/gm, "");   // a fenced diff inside a report is fine
  if (/^(diff --git |@@ |\+\+\+ |--- a\/|Index: )/m.test(prose)) return false;            // a bare diff
  // "> " lines are not counted: command logs (npm, shells) start lines with ">" too
  const marks = (prose.match(/^\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s)|\*\*\S|`[^`\n]+`/gm) || []).length + (t.length - prose.length > 0 ? 1 : 0);
  return marks >= 2;
}

/** Markdown text -> HTML string. Unknown syntax stays as plain text. */
export function markdownLite(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n"), out = [];
  let para = [], list = null, fence = null;
  const flushPara = () => { if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; };
  const flushList = () => { if (list) out.push(`<${list.tag}>${list.items.map((x) => `<li>${inline(x)}</li>`).join("")}</${list.tag}>`); list = null; };
  for (const raw of lines) {
    if (fence) {                                           // inside ``` ... ```
      if (/^\s*(```|~~~)\s*$/.test(raw)) { out.push(`<pre>${esc(fence.join("\n"))}</pre>`); fence = null; } else fence.push(raw);
      continue;
    }
    if (/^\s*(```|~~~)/.test(raw)) { flushPara(); flushList(); fence = []; continue; }
    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); flushList(); continue; }
    let m;
    if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/))) {
      flushPara(); flushList();
      const n = Math.min(6, m[1].length + 3);             // # -> h4 ... so a result never shouts over the page
      out.push(`<h${n}>${inline(m[2])}</h${n}>`);
    } else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara(); flushList(); out.push("<hr>");
    } else if ((m = line.match(/^\s*[-*+]\s+(.*)$/)) || (m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara();
      const tag = /^\s*\d/.test(line) ? "ol" : "ul";
      if (list && list.tag !== tag) flushList();
      (list ||= { tag, items: [] }).items.push(m[1]);
    } else if ((m = line.match(/^\s*>\s?(.*)$/))) {
      flushPara(); flushList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else if (list && /^\s{2,}\S/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;   // a wrapped list item
    } else {
      flushList(); para.push(line.trim());
    }
  }
  if (fence) out.push(`<pre>${esc(fence.join("\n"))}</pre>`);   // an unclosed fence still shows its text
  flushPara(); flushList();
  return out.join("");
}
