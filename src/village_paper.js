// Draws The Village Times (newspaper.js writes it). Used by the agent village page and the web dashboard.

import { villageTimes } from "./newspaper.js";

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
}

/** <article class="pv-times"> for a village state. sprites: folder with the pet pictures. */
export function paperView(state, { sprites = "village/sprites/", date = new Date() } = {}) {
  const t = villageTimes(state), star = t.stars[0], top = Math.max(1, ...t.days.map((d) => d.count));
  const lead = el("div", "lead");
  if (star) {
    const i = el("img");
    i.src = `${sprites}${star.sprite}_happy_f1.png`;
    i.alt = star.name;
    lead.append(i);
  }
  lead.append(el("div", "", el("h3", "", t.headline), el("p", "", t.lead)));
  const week = el("div", "week", ...t.days.map((d) => {
    const bar = el("i");
    bar.style.height = `${Math.round((d.count / top) * 46)}px`;
    return el("div", "", String(d.count), bar, d.day.slice(0, 3));
  }));
  const day = date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return el("article", "pv-times", el("div", "mast", "The Village Times"), el("div", "date", day), lead,
    ...t.stories.flatMap((s) => [el("h4", "", s.title), el("p", "", s.text)]), week);
}
