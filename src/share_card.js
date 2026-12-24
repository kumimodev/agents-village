// "Share my week": a 1200x630 picture to post anywhere, drawn in the browser and never uploaded.
// Used by the agent village page (agents/page/share.js) and by the Village Times tab of Agents Village.

import { WORKERS } from "./pet_sprites.js";

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/** card: { title, lines[], star: { name, sprite, count } | null }. Returns a <canvas>. */
export async function drawShareCard(card, { sprites = "village/sprites/", footer = "" } = {}) {
  const W = 1200, H = 630, c = document.createElement("canvas"), g = c.getContext("2d"), { title, lines, star } = card;
  c.width = W; c.height = H;
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#17110e"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#2a211c"; g.fillRect(24, 24, W - 48, H - 48);
  g.strokeStyle = "#5b4630"; g.lineWidth = 8; g.strokeRect(24, 24, W - 48, H - 48);
  const mono = 'ui-monospace, "Cascadia Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
  g.fillStyle = "#f4d284"; g.font = `bold 54px ${mono}`; g.fillText(title, 70, 120, W - 140);   // never past the frame, whatever the font
  g.fillStyle = "#f4ead0"; g.font = `bold 34px ${mono}`;
  const step = lines.length > 4 ? 48 : 56;                  // five lines sit a little closer, so the pets keep their room
  lines.forEach((l, i) => g.fillText(l, 70, 196 + i * step, 700));
  if (star) {
    const img = await load(`${sprites}${star.sprite}_happy_f1.png`);
    if (img) g.drawImage(img, 840, 110, 260, 260);
    g.fillStyle = "#f4d284"; g.font = `bold 26px ${mono}`; g.textAlign = "center";
    g.fillText("Worker of the week", 970, 405);
    g.fillStyle = "#f4ead0"; g.fillText(`${star.name}, ${plural(star.count, "task")}`, 970, 442);
    g.textAlign = "left";
  }
  const pets = await Promise.all(WORKERS.map((w) => load(`${sprites}${w.sprite}_idle_f1.png`)));
  pets.forEach((img, i) => img && g.drawImage(img, 70 + i * 84, 452, 72, 72));
  if (footer) { g.fillStyle = "#bba884"; g.font = `24px ${mono}`; g.fillText(footer, 70, 570); }
  return c;
}

/** Saves a canvas as name-YYYY-MM-DD.png. */
export async function downloadCanvas(c, name) {
  const blob = await new Promise((ok) => c.toBlob(ok, "image/png")), a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const d = new Date(), p2 = (n) => String(n).padStart(2, "0");
  a.download = `${name}-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
