// Draws The Village Times (newspaper.js writes it). Used by the agent village page and the web dashboard.

import { homeWeekCard, villageTimes } from "./newspaper.js";
import { keepBadges } from "./home_badges.js";

/** The home pets' badges as the strip saved them (same browser storage), plus any this state proves. Read only. */
function homeBadges(state) {
  let saved = {};
  try { saved = JSON.parse(globalThis.localStorage?.getItem("pv-home-badges") || "{}"); } catch { /* none yet */ }
  try { return keepBadges(state, saved).list; } catch { return null; }
}

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
}

/** "Share my week" under the paper: draws the picture, shows it and offers it as a download. */
function shareRow(getState, sprites, footer) {
  const out = el("div", "share-out"), btn = el("button", "share-btn", "Share my week");
  btn.type = "button";
  btn.title = "Draws a picture of this week to post anywhere. Made on this computer, never uploaded.";
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      const { drawShareCard } = await import("./share_card.js");
      // the numbers as they are now, not when the paper was printed
      const c = await drawShareCard(homeWeekCard(getState()), { sprites, footer }), url = c.toDataURL("image/png");
      const img = el("img"), a = el("a", "share-save", "Save picture"), d = new Date(), p2 = (n) => String(n).padStart(2, "0");
      img.src = url;
      img.alt = "My week in Agents Village";
      a.href = url;
      a.download = `pet-village-week-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.png`;
      const row = el("div", "", a);
      // phones: the system share sheet (Messages, Photos, socials) when the browser can share files
      const blob = await new Promise((ok) => c.toBlob(ok, "image/png")), file = blob && new File([blob], a.download, { type: "image/png" });
      if (file && navigator.canShare?.({ files: [file] })) {
        const sh = el("button", "share-native", "Share…");
        sh.type = "button";
        sh.addEventListener("click", () => navigator.share({ files: [file], title: "My week in Agents Village" }).catch(() => {}));
        row.append(" · ", sh);
      } else row.append(el("span", "", " · or right-click the picture to copy it"));
      out.replaceChildren(img, row);
    } catch (e) { out.replaceChildren(el("p", "", `The picture could not be drawn: ${e.message}`)); }
    btn.disabled = false;
  });
  return el("div", "share", btn, out);
}

/** <article class="pv-times"> for a village state. sprites: folder with the pet pictures. share: a function returning the live state adds the "Share my week" button (Agents Village itself). */
export function paperView(state, { sprites = "village/sprites/", date = new Date(), share = false, footer = "kumimo.dev" } = {}) {
  const t = villageTimes(state, { badges: typeof share === "function" ? homeBadges(state) : null }), star = t.stars[0], top = Math.max(1, ...t.days.map((d) => d.count));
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
    ...t.stories.flatMap((s) => [el("h4", "", s.title), el("p", "", s.text)]), week, ...(typeof share === "function" ? [shareRow(share, sprites, footer)] : []));
}
