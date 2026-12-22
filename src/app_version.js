// Dynamic app version helpers for strip.html and index.html.
// Prefers Tauri's runtime app version when available and falls back to the first
// entry in src/changelog.json so UI version labels never go stale.

/** Normalize a version string ("v0.4.5" or "0.4.5") to "0.4.5", or null if invalid. */
export function normalizeVersion(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/^v/i, "");
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(trimmed) ? trimmed : null;
}

/** Extract the latest version from parsed changelog.json entries (first entry). */
export function latestChangelogVersion(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const first = entries[0];
  return first && typeof first === "object" ? normalizeVersion(first.version) : null;
}

/** Format the badge shown in index.html ("v0.4.5", or "" when unavailable). */
export function formatVersionBadge(version) {
  const v = normalizeVersion(version);
  return v ? `v${v}` : "";
}

/** Format the Patch Notes menu item in strip.html ("Patch Notes (v0.4.5)" or "Patch Notes"). */
export function formatPatchNotesButton(version) {
  const v = normalizeVersion(version);
  return v ? `Patch Notes (v${v})` : "Patch Notes";
}

/**
 * Resolve the active version dynamically:
 * 1) Tauri app version (window.__TAURI__.app.getVersion), when available.
 * 2) First entry's version from changelog.json.
 */
export async function resolveAppVersion({ getTauriVersion, fetchChangelog } = {}) {
  if (typeof getTauriVersion === "function") {
    try {
      const v = normalizeVersion(await getTauriVersion());
      if (v) return v;
    } catch {
      // Fall through to changelog.json when running outside Tauri or lacking permission.
    }
  }
  if (typeof fetchChangelog === "function") {
    try {
      const entries = await fetchChangelog();
      const v = latestChangelogVersion(entries);
      if (v) return v;
    } catch {
      // Non-fatal: caller falls back to versionless label.
    }
  }
  return null;
}
