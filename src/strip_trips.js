// Pure per-pet trip state machine for the desktop strip.
//   claim:  free -> to_pending -> pickup -> to_station -> free (working at station)
//   finish: free -> to_mailbox -> deliver -> returning -> free
// Trips are immutable values; `stepTrip` returns the next trip plus movement intent.

export const PHASE = Object.freeze({
  FREE: "free",
  TO_PENDING: "to_pending",
  PICKUP: "pickup",
  TO_STATION: "to_station",
  TO_MAILBOX: "to_mailbox",
  DELIVER: "deliver",
  RETURNING: "returning",
});

export const TRIP_SPEED = 170;      // px/s along the road
export const ARRIVE_PX = 2;
export const PICKUP_S = 0.7;
export const DELIVER_S = 1.2;
export const WALK_TIMEOUT_S = 30;   // safety: never get stuck walking

export const createTrip = () => ({ phase: PHASE.FREE, t: 0 });
export const isTripActive = (trip) => trip.phase !== PHASE.FREE;

/** Classify a pet mode transition as "claim" | "finish" | "cancel" | null. */
export function classifyModeChange(prev, next) {
  if (prev == null || prev === next) return null;
  if (next === "offline") return "cancel";
  if (next === "working" && (prev === "idle" || prev === "sleeping")) return "claim";
  if (prev === "working" && next === "idle") return "finish";
  if (prev === "working" && next === "sleeping") return "cancel";
  return null;
}

export function applyTripEvent(trip, event) {
  switch (event) {
    case "claim": return { phase: PHASE.TO_PENDING, t: 0 };
    case "finish": return { phase: PHASE.TO_MAILBOX, t: 0 };
    case "cancel": return trip.phase === PHASE.FREE ? trip : createTrip();
    default: return trip;
  }
}

const GOAL = {
  [PHASE.TO_PENDING]: "pending",
  [PHASE.PICKUP]: "pending",
  [PHASE.TO_STATION]: "station",
  [PHASE.TO_MAILBOX]: "mailbox",
  [PHASE.DELIVER]: "mailbox",
  [PHASE.RETURNING]: "home",
};
const FACING = { [PHASE.PICKUP]: -1, [PHASE.DELIVER]: 1 };   // toward the board / mailbox
const NEXT = {
  [PHASE.TO_PENDING]: PHASE.PICKUP,
  [PHASE.PICKUP]: PHASE.TO_STATION,
  [PHASE.TO_STATION]: PHASE.FREE,
  [PHASE.TO_MAILBOX]: PHASE.DELIVER,
  [PHASE.DELIVER]: PHASE.RETURNING,
  [PHASE.RETURNING]: PHASE.FREE,
};
const DWELL = { [PHASE.PICKUP]: PICKUP_S, [PHASE.DELIVER]: DELIVER_S };

/**
 * Advance a trip by dt seconds.
 * spots: { pending, station, mailbox, home } target x-coordinates.
 * Returns { trip, goalX|null, facing: -1|0|1 } — goalX null means "free behaviour".
 */
export function stepTrip(trip, x, spots, dt) {
  let { phase, t } = trip;
  t += Math.max(0, dt);
  if (phase !== PHASE.FREE) {
    const goal = spots[GOAL[phase]];
    const dwell = DWELL[phase];
    const near = Math.abs(goal - x) <= ARRIVE_PX;
    // Dwell phases (pickup/deliver) only complete once the pet is in place and the timer elapsed.
    if (t >= WALK_TIMEOUT_S || (near && (dwell == null || t >= dwell))) {
      phase = NEXT[phase];
      t = 0;
    }
  }
  const next = phase === trip.phase && t === trip.t ? trip : { phase, t };
  const key = GOAL[phase];
  return { trip: next, goalX: key ? spots[key] : null, facing: FACING[phase] ?? 0 };
}

/** 0..1 progress through a dwell phase (pickup / deliver). */
export function dwellProgress(trip) {
  const d = DWELL[trip.phase];
  return d ? Math.min(1, trip.t / d) : 0;
}
