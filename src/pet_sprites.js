// Pure sprite manifest and bundled asset path helpers for the village strip.
// All sprites are bundled under src/sprites/ so the desktop strip renders 100% offline.

// 五色石 (Five-Color Stones) per-worker palette: contrast-verified 4-stop ramps over
// grass #4e8c3f and night #121826. Source: kb/research/pv-wuseshi-palette-01.md.
// Outline stays the dark village outline for every worker (never inverted/lightened).
export const STONE_OUTLINE = "#1a1622";
export const STONE_PALETTE = Object.freeze({
  lulu: Object.freeze({ highlight: "#FFB0A0", base: "#E85040", shadow: "#9A2820", glow: "#FF7860" }), // 赤
  ren: Object.freeze({ highlight: "#B8F0E0", base: "#3AA898", shadow: "#1E6858", glow: "#50D8C8" }), // 青
  pip: Object.freeze({ highlight: "#FFF0B0", base: "#D4A020", shadow: "#8A6010", glow: "#FFD040" }), // 黃
  mira: Object.freeze({ highlight: "#F0F4FF", base: "#C8D0E0", shadow: "#8090B0", glow: "#E0E8FF" }), // 白
  bram: Object.freeze({ highlight: "#C0A0D8", base: "#6A3878", shadow: "#381848", glow: "#A070C8" }), // 黑/紫
  nova: Object.freeze({ highlight: "#A0C0F0", base: "#2858A8", shadow: "#102860", glow: "#5088D0" }), // 藍
  coco: Object.freeze({ highlight: "#F4FFFC", base: "#8FDCCF", shadow: "#3E8F86", glow: "#B8F5EA" }),
  sol: Object.freeze({ highlight: "#FFF9E5", base: "#FFF0C9", shadow: "#C9965B", glow: "#FFD97A" }),
});

const worker = (id, name, sprite, stone, floating) =>
  Object.freeze({ id, name, sprite, color: STONE_PALETTE[stone].base, stone: STONE_PALETTE[stone], floating, station: stone });

export const WORKERS = Object.freeze([
  worker("pet-mira", "Mira", "mira", "mira", false),
  worker("pet-bram", "Bram", "bram", "bram", true),
  worker("pet-lulu", "Lulu", "lulu", "lulu", false),
  worker("pet-ren", "Ren", "ren", "ren", false),
  worker("pet-pip", "Pip", "pip", "pip", false),
  worker("pet-nova", "Nova", "nova", "nova", false),
  worker("pet-coco", "Coco", "coco", "coco", false),
  worker("pet-sol", "Sol", "sol", "sol", false),
]);

// Pictures the strip draws: everything except the grey offline art (see spriteStateFor).
export const SPRITE_STATES = Object.freeze(["idle", "working", "happy", "eating", "hungry", "sick", "sleeping"]);
// Full per-pet sprite sheet shipped on disk.
export const SPRITE_ALL_STATES = Object.freeze(["idle", "working", "happy", "eating", "hungry", "sick", "sleeping", "offline"]);
/** Picture set for a pet mode. The *_offline_* art is painted grey, so offline pets use the full-colour sleeping art. */
export const spriteStateFor = (mode) => (mode === "offline" ? "sleeping" : mode);
export const SPRITE_FRAMES = Object.freeze([1, 2]);
export const SPRITE_BASE_PATH = "./sprites";

const SAFE_SEGMENT = /^[a-z0-9_]+$/;

/**
 * Returns the bundled PNG filename for a (sprite, state, frame) tuple.
 * `frame` is 1-based (1 or 2).
 */
export function spriteFilename(sprite, state, frame) {
  if (typeof sprite !== "string" || !SAFE_SEGMENT.test(sprite)) {
    throw new RangeError(`Invalid sprite identifier: ${String(sprite)}`);
  }
  if (typeof state !== "string" || !SAFE_SEGMENT.test(state)) {
    throw new RangeError(`Invalid sprite state: ${String(state)}`);
  }
  if (!Number.isInteger(frame) || frame < 1) {
    throw new RangeError(`Invalid sprite frame: ${String(frame)}`);
  }
  return `${sprite}_${state}_f${frame}.png`;
}

/**
 * Returns the relative bundled asset URL (`./sprites/<sprite>_<state>_f<frame>.png`)
 * resolved against strip.html's local Tauri origin (100% offline-safe).
 */
export function spriteAssetUrl(sprite, state, frame) {
  return `${SPRITE_BASE_PATH}/${spriteFilename(sprite, state, frame)}`;
}

/**
 * Enumerates every (worker, state, frame) sprite asset required by strip.js.
 */
export function requiredSpriteAssets(
  workers = WORKERS,
  states = SPRITE_STATES,
  frames = SPRITE_FRAMES,
) {
  const assets = [];
  for (const worker of workers) {
    for (const state of states) {
      for (const frame of frames) {
        const filename = spriteFilename(worker.sprite, state, frame);
        assets.push({
          workerId: worker.id,
          workerName: worker.name,
          sprite: worker.sprite,
          state,
          frame,
          filename,
          url: `${SPRITE_BASE_PATH}/${filename}`,
        });
      }
    }
  }
  return assets;
}
