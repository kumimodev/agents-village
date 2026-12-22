// Plan limits for the home village's villagers, from the dashboard's quota block: Bram (Antigravity buckets) and
// Nova (Copilot monthly count). A pet whose plan is 90%+ used looks hungry and its card says until when
// (pet_moods.js lowPlan / moodNote, the same rule the agent village uses for Claude Code plans).

/** { workerId: { used, label, resets_at } } from state.quota; missing or broken parts are skipped. */
export function homePlans(quota, now = Date.now()) {
  const out = {};
  const groups = Array.isArray(quota?.agy?.groups) ? quota.agy.groups : [];
  let worst = null;
  for (const g of groups) for (const b of Array.isArray(g?.buckets) ? g.buckets : []) {
    if (b?.remaining == null || b.remaining === "" || typeof b.remaining === "boolean") continue;   // unknown is not empty
    const left = Number(b.remaining);
    if (!Number.isFinite(left)) continue;
    if (b.reset && Date.parse(b.reset) <= now) continue;                // already reset: that number is old
    if (!worst || left < worst.left) worst = { left, label: `${g.name || "Antigravity"} (${b.window || "plan"})`, reset: b.reset || null };
  }
  if (worst) out["pet-bram"] = { used: Math.round((1 - Math.max(0, Math.min(1, worst.left))) * 100), label: worst.label, resets_at: worst.reset };
  const cp = quota?.copilot, pct = Number(cp?.pct ?? (cp?.limit ? (cp.used / cp.limit) * 100 : NaN));
  if (Number.isFinite(pct)) out["pet-nova"] = { used: Math.round(pct), label: "Copilot monthly", resets_at: null };
  return out;
}

/** Puts each plan on its worker record (never over a plan the server already sent). */
export function attachHomePlans(state, now = Date.now()) {
  const plans = homePlans(state?.quota, now);
  for (const w of Array.isArray(state?.workers) ? state.workers : []) if (w && plans[w.id] && !w.plan) w.plan = plans[w.id];
  return state;
}
