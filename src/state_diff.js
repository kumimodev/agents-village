const workers = (s) => (s && Array.isArray(s.workers) ? s.workers : []);
const history = (s) => (s && Array.isArray(s.history) ? s.history : []);

export function pendingReviewIds(state) {
  return history(state).filter((h) => h && h.review_status === "pending").map((h) => h.id);
}

export function countReviews(state) {
  return pendingReviewIds(state).length;
}

export function pendingQueueCount(state) {
  return state && Array.isArray(state.pending) ? state.pending.length : 0;
}

/**
 * Diff two /api/state snapshots.
 * Returns { changes: [{id, type: "status"|"enabled"|"added"|"removed", from, to}],
 *           newReviews: [ids], reviewCount, queueCount, changed }
 */
export function diffState(prev, next) {
  const changes = [];
  const prevById = new Map(workers(prev).map((w) => [w.id, w]));
  const nextById = new Map(workers(next).map((w) => [w.id, w]));

  for (const [id, w] of nextById) {
    const p = prevById.get(id);
    if (!p) {
      if (prev) changes.push({ id, type: "added", from: null, to: w.status });
      continue;
    }
    if (p.status !== w.status) changes.push({ id, type: "status", from: p.status, to: w.status });
    if (p.enabled !== w.enabled) changes.push({ id, type: "enabled", from: p.enabled, to: w.enabled });
    if (p.mode !== w.mode) changes.push({ id, type: "mode", from: p.mode, to: w.mode });
    if (p.online !== w.online) changes.push({ id, type: "online", from: p.online, to: w.online });
    if (p.state !== w.state) changes.push({ id, type: "state", from: p.state, to: w.state });
    if ((p.claimed_now || 0) !== (w.claimed_now || 0)) {
      changes.push({ id, type: "claimed_now", from: p.claimed_now || 0, to: w.claimed_now || 0 });
    }
    if ((p.stats?.done_today ?? null) !== (w.stats?.done_today ?? null)) {
      changes.push({
        id,
        type: "done_today",
        from: p.stats?.done_today ?? null,
        to: w.stats?.done_today ?? null,
      });
    }
  }
  for (const [id, p] of prevById) {
    if (!nextById.has(id)) changes.push({ id, type: "removed", from: p.status, to: null });
  }

  const before = new Set(pendingReviewIds(prev));
  const newReviews = pendingReviewIds(next).filter((id) => !before.has(id));
  const reviewCount = countReviews(next);
  const queueCount = pendingQueueCount(next);
  const changed =
    !prev ||
    changes.length > 0 ||
    newReviews.length > 0 ||
    reviewCount !== countReviews(prev) ||
    queueCount !== pendingQueueCount(prev);

  return { changes, newReviews, reviewCount, queueCount, changed };
}
