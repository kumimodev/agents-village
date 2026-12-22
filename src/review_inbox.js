// To-review inbox: split by supervisor (owner from job meta) and robust card rendering.

import { looksLikeMarkdown, markdownLite } from "./markdown_lite.js";

/** A result as formatted Markdown when it reads as Markdown, otherwise exactly as written. */
const resultHtml = (text, cls = "") => (looksLikeMarkdown(text) ? `<div class="pv-md${cls ? ` ${cls}` : ""}">${markdownLite(text)}</div>` : `<pre${cls ? ` class="${cls}"` : ""}>${escapeHtml(text)}</pre>`);

export const REVIEW_OWNERS = Object.freeze([
  { id: "main", label: "Main" },
  { id: "other", label: "Other" },
]);

const ALIASES = {};
const asObj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

/** Owner id of a job: job.owner (API field), else job.meta.owner / meta.supervisor; unknown or unowned -> "other". */
export function jobOwner(job) {
  const j = asObj(job);
  const meta = asObj(j.meta);
  for (const raw of [j.owner, meta.owner, meta.supervisor]) {
    if (typeof raw !== "string") continue;
    const k = raw.trim().toLowerCase();
    const id = ALIASES[k] || k;
    if (REVIEW_OWNERS.some((o) => o.id === id && id !== "other")) return id;
  }
  return "other";
}

/** [{id,label,count,jobs}] in that order. */
export function splitReviewsByOwner(reviews) {
  const list = Array.isArray(reviews) ? reviews.filter((j) => j && typeof j === "object") : [];
  return REVIEW_OWNERS.map((o) => {
    const jobs = list.filter((j) => jobOwner(j) === o.id);
    return { id: o.id, label: o.label, count: jobs.length, jobs };
  });
}

/** Default tab: the requested one if valid, else the first non-empty owner, else the first. */
export function pickOwnerTab(groups, wanted) {
  if (groups.some((g) => g.id === wanted)) return wanted;
  return (groups.find((g) => g.count > 0) || groups[0]).id;
}

const text = (v) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

/** Everything a card needs, tolerant of missing meta / result / result_by / title. */
export function reviewCardModel(job) {
  const j = asObj(job);
  const meta = asObj(j.meta);
  const id = text(j.id) || "(unknown job)";
  const input = text(j.input);
  const category = text(j.category) || text(j.type) || "uncategorised";
  // Fallback title is "<type> · <job id>" so a card is never untitled; the brief stays under Details.
  const title = text(j.title) || text(meta.title) || text(meta.topic) || `${category} · ${id}`;
  const result = text(j.result);
  const error = text(j.error);
  const failed = ["failed", "error"].includes(text(j.status).toLowerCase());
  let notice = "";
  if (error) notice = `Error: ${error}`;
  else if (failed) notice = "Error: the job failed and produced no result.";
  else if (!result) notice = "Empty result: this job finished without any output.";
  return {
    id,
    title,
    category,
    by: text(j.result_by) || text(j.claimed_by) || text(j.worker) || "unknown",
    finishedAt: text(j.finished_at),
    brief: input,
    status: text(j.status),
    result,
    notice,
    blank: !result,
    owner: jobOwner(j),
  };
}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** HTML for one To-review card. `fmtTime` formats finished_at (defaults to the raw value). */
export function renderReviewCard(job, fmtTime = (s) => s) {
  const m = reviewCardModel(job);
  const when = m.finishedAt ? ` · ${escapeHtml(fmtTime(m.finishedAt))}` : "";
  const body = m.notice
    ? `<p class="card-notice" role="alert">${escapeHtml(m.notice)}</p>`
    : "";
  const result = m.result ? `<details open><summary>Result</summary>${resultHtml(m.result)}</details>` : "";
  const id = escapeHtml(m.id);
  const details = `<div class="card-details" id="d-${id}" hidden>` +
    `<div class="mut">Status: ${escapeHtml(m.status || "unknown")} · Owner: ${escapeHtml(m.owner)}</div>` +
    `<h4>Job brief</h4><pre class="brief">${escapeHtml(m.brief || "(no brief recorded)")}</pre>` +
    `<h4>Result</h4>${resultHtml(m.result || "(no result)", "full-result")}</div>`;
  return `<div class="card${m.blank ? " blank" : ""}" data-id="${id}">` +
    `<div class="row"><span><span class="tag">${escapeHtml(m.category)}</span> <span class="mut">by ${escapeHtml(m.by)}${when}</span></span><code>${id}</code></div>` +
    `<div class="card-title">${escapeHtml(m.title)}</div>${body}${result}` +
    `<button class="details" data-details="${id}" aria-expanded="false" aria-controls="d-${id}">Details</button>${details}` +
    `<input type="text" class="note" placeholder="Note (optional)" maxlength="2000" id="n-${id}">` +
    `<button class="ok" data-v="approve" data-j="${id}">Approve</button> <button class="no" data-v="reject" data-j="${id}">Reject</button></div>`;
}
