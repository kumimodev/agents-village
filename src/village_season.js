// Weather and festivals (v0.6.0). Pure helpers; strip.js does the fetching, village_scene.js the drawing.

// Open-Meteo: free, no account or key. The request only carries Singapore's location.
export const WEATHER_URL = "https://api.open-meteo.com/v1/forecast?latitude=1.35&longitude=103.82&current=weather_code,precipitation";
export const WEATHER_EVERY_MS = 30 * 60e3;
export const WEATHERS = Object.freeze(["clear", "cloudy", "rain", "storm"]);

/** WMO weather code -> clear | cloudy | rain | storm. Anything unknown is clear.
 *  Drizzle (51-57) shows as cloudy: in Singapore the forecast calls most grey hours "drizzle" (57% of a December week
 *  drew rain, while from a window it looked cloudy). Rain and showers need some actual water in the last 15 minutes. */
export function weatherFor(payload) {
  const raw = payload?.current?.weather_code, mm = payload?.current?.precipitation;
  const code = typeof raw === "number" ? raw : NaN;
  if (code >= 95 || code === 65 || code === 82) return "storm";
  if (code >= 61) return typeof mm === "number" && mm < 0.1 ? "cloudy" : "rain";
  if ((code >= 51 && code <= 57) || code === 3 || code === 45 || code === 48) return "cloudy";
  return "clear";
}

export const FESTIVALS = Object.freeze(["christmas", "newyear", "midautumn", "halloween"]);
const VILLAGE_ZONE = "Asia/Singapore", formats = new Map();
/** Calendar readers for one time zone ("" = this computer's own), made once. */
const calendars = (zone) => {
  if (!formats.has(zone)) {
    const opt = { month: "numeric", day: "numeric", ...(zone ? { timeZone: zone } : {}) };
    formats.set(zone, { lunar: new Intl.DateTimeFormat("en-u-ca-chinese", opt), solar: new Intl.DateTimeFormat("en-u-ca-gregory", opt) });
  }
  return formats.get(zone);
};
const monthDay = (fmt, ms) => {
  const parts = fmt.formatToParts(new Date(ms)), get = (t) => parts.find((p) => p.type === t)?.value ?? "";
  return [/^\d+$/.test(get("month")) ? Number(get("month")) : 0, Number(get("day")) || 0];   // leap months ("8bis") don't count
};

/** Festival for a moment, or null. Dates are Singapore's (the home village); the agent village passes local: true to use the viewer's own date. */
export function festivalAt(nowMs, { local = false } = {}) {
  const { lunar: LUNAR, solar: SOLAR } = calendars(local ? "" : VILLAGE_ZONE);
  const [m, d] = monthDay(SOLAR, nowMs);
  if (m === 12 && d <= 26) return "christmas";
  if (m === 10 && d >= 24) return "halloween";
  const [lm, ld] = monthDay(LUNAR, nowMs);
  if ((lm === 12 && ld >= 20) || (lm === 1 && ld <= 15)) return "newyear";   // a week or so before, until 元宵
  if (lm === 8 && ld >= 8 && ld <= 16) return "midautumn";
  return null;
}

/** ?weather=rain / ?festival=newyear on the strip's address: preview without waiting for the day. */
export function previewOf(search) {
  const q = new URLSearchParams(search || ""), pick = (key, list) => (list.includes(q.get(key)) ? q.get(key) : null);
  return { weather: pick("weather", WEATHERS), festival: pick("festival", FESTIVALS) };
}
