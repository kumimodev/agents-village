// Pure geometry + label helpers for the strip's world landmarks (Pending sign, Review mailbox).

export const PENDING_W = 76;
export const PENDING_H = 80;
export const MAILBOX_W = 80;
export const MAILBOX_H = 88;
export const RESEARCH_BOARD_W = 148;
export const RESEARCH_BOARD_H = 28;
export const MAILBOX_RIGHT_INSET = 46;   // mailbox centre distance from the right edge
export const SPOT_PENDING_MARGIN = 20;   // pet stands this far right of the strip's board column

/** Compact count text: "0".."99", then "99+". Non-finite / negative values read as 0. */
export function formatCount(n) {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return v > 99 ? "99+" : String(v);
}

/**
 * Landmark rects and the road x-coordinates pets stop at.
 * groundY: top of the visible ground; boardW: reserved left column width.
 */
export function landmarkLayout(W, groundY, boardW) {
  const mailboxCx = Math.max(boardW + 160, W - MAILBOX_RIGHT_INSET);
  return {
    researchBoard: { rect: [boardW + 2, 0, RESEARCH_BOARD_W, RESEARCH_BOARD_H] },
    pending: { rect: [6, groundY + 42 - PENDING_H, PENDING_W, PENDING_H], spotX: boardW + SPOT_PENDING_MARGIN },
    mailbox: {
      cx: mailboxCx,
      rect: [mailboxCx - MAILBOX_W / 2, groundY + 42 - MAILBOX_H, MAILBOX_W, MAILBOX_H],
      spotX: mailboxCx - MAILBOX_W / 2 - 18,
    },
  };
}

/** Number of pinned note sprites on the Pending sign (0..3). */
export const pendingNotes = (queue) => Math.min(3, Math.max(0, Math.floor(Number(queue) || 0)));
