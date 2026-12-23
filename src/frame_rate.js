// How often the strip draws. Walking pets, rain, planes and parcels get the full rate; a still village
// (pets at home or at work, no rain) is drawn at half the rate, which nobody can see in 2-frame pixel art
// but which saves CPU in an app that is on all day. ?fps=N always wins.
export const DEFAULT_FPS = 30;

export function fpsFromQuery(search) {
  const n = Number(new URLSearchParams(search || "").get("fps"));
  return n ? Math.min(240, Math.max(5, n)) : null;
}

export function frameMs({ fixedFps = null, pets = [], weather = "clear", fx = null } = {}) {
  if (fixedFps) return 1000 / fixedFps;
  const busy = pets.some((p) => p.moving) || weather === "rain" || weather === "storm"   // cloudy only greys the colours
    || !!(fx && (fx.planes?.length || fx.packets?.length || fx.bursts?.length));
  return 1000 / (busy ? DEFAULT_FPS : DEFAULT_FPS / 2);
}
