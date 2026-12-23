// "No signal": when the village has not heard from its server for a while, say so on the strip instead of
// showing the last picture as if it were live (a phone looking at the web village while home is down).
export const QUIET_MS = 30_000;

export function signalNote(lastOkMs, startedMs, nowMs) {
  const since = lastOkMs || startedMs;
  if (!(nowMs - since >= QUIET_MS)) return null;
  if (!lastOkMs) return "NO SIGNAL";
  const min = Math.floor((nowMs - lastOkMs) / 60_000);
  const ago = min < 1 ? "JUST NOW" : min < 60 ? `${min} MIN AGO` : min < 48 * 60 ? `${Math.floor(min / 60)} H AGO` : `${Math.floor(min / 1440)} DAYS AGO`;
  return `NO SIGNAL · LAST NEWS ${ago}`;
}
