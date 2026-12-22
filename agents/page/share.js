// "Share my week": a 1200x630 picture of your week in the village, to post anywhere. Drawn locally, never uploaded.

import { weekCard } from "./village/newspaper.js";
import { downloadCanvas, drawShareCard } from "./village/share_card.js";

export const HOME = "github.com/kumimodev/agents-village";

export const shareCard = (state, sprites = "village/sprites/", usage = null) => drawShareCard(weekCard(state, usage), { sprites, footer: HOME });

export async function downloadShareCard(state, usage = null) {
  downloadCanvas(await shareCard(state, undefined, usage), "pet-village-week");
}
