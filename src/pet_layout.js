// Pure sprite orientation, and grounding helpers for the village strip.

// Sprites whose unflipped PNG artwork faces left (tail on the right edge).
export const FACES_LEFT = new Set(["lulu", "pip"]);

// 32x32 pixel-art sprites rendered at 64x64 have transparent bottom padding:
// 3px (6px scaled) when standing/working and 4-5px (8-10px scaled) when sleeping/offline.
export const GROUND_SINK_STAND = 6;
export const GROUND_SINK_REST = 9;

/**
 * Returns true if the sprite should be horizontally mirrored for the pet's
 * current movement/facing direction (`dir`: +1 right, -1 left) so it walks head-first.
 */
export function shouldFlipSprite(sprite, dir) {
  return FACES_LEFT.has(sprite) ? dir > 0 : dir < 0;
}

/**
 * Vertical pixel sink to seat non-floating pets cleanly onto their dirt-road shadows.
 * Floating pets (Bram) return 0 so their hover offset is preserved.
 */
export function petGroundOffset(floating, mode) {
  if (floating) return 0;
  return mode === "sleeping" || mode === "offline" ? GROUND_SINK_REST : GROUND_SINK_STAND;
}
