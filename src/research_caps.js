// Research pool caps + unreviewed count, read from the server state (never hard-coded).
// Sources, in order: state.research_alert.cap -> "(n/CAP)" in research_alert.message (backlog_refill.py
// MAX_UNREVIEWED) -> sum of state.research_inboxes[].cap (backlog_refill.py OWNER_CAPS via dashboard.py).
// If none is present the cap is null and callers must render the count without a denominator.

const num = (v) => (v !== null && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : null);

/** Per-owner inboxes from state.research_inboxes: [{owner,label,pending,cap}] (junk entries dropped). */
export function researchInboxes(state) {
  const list = state && Array.isArray(state.research_inboxes) ? state.research_inboxes : [];
  return list
    .filter((i) => i && typeof i === "object" && typeof i.owner === "string" && i.owner)
    .map((i) => ({
      owner: i.owner,
      label: typeof i.label === "string" && i.label ? i.label : i.owner,
      pending: num(i.pending) ?? 0,
      cap: num(i.cap),
    }));
}

/** Total unreviewed cap and where it came from: {total, source: "alert"|"message"|"inboxes"|null}. */
export function researchCaps(state) {
  const ra = state && typeof state === "object" && state.research_alert && typeof state.research_alert === "object"
    ? state.research_alert : null;
  const explicit = ra ? num(ra.cap) : null;
  if (explicit) return { total: explicit, source: "alert" };
  const m = ra && typeof ra.message === "string" ? ra.message.match(/(\d+)\s*\/\s*(\d+)/) : null;
  if (m && Number(m[2]) > 0) return { total: Number(m[2]), source: "message" };
  const caps = researchInboxes(state).map((i) => i.cap).filter((c) => c !== null);
  const sum = caps.reduce((a, b) => a + b, 0);
  if (caps.length && sum > 0) return { total: sum, source: "inboxes" };
  return { total: null, source: null };
}

/** Unreviewed (finished, awaiting review) count: research_alert.unreviewed_count, else the inbox sum. */
export function researchUnreviewed(state) {
  const ra = state && typeof state === "object" ? state.research_alert : null;
  const n = ra && typeof ra === "object" ? num(ra.unreviewed_count) : null;
  if (n !== null) return n;
  return researchInboxes(state).reduce((a, i) => a + i.pending, 0);
}

/** Header text for the Review Board pools. Null without data. */
export function poolsSummary(state) {
  const inboxes = researchInboxes(state).filter((i) => i.cap !== null);
  if (!inboxes.length) return null;
  const { total } = researchCaps(state);
  return `Pools: ${inboxes.map((i) => `${i.label} ${i.cap}`).join(", ")}${total ? ` — total ${total}` : ""}`;
}
