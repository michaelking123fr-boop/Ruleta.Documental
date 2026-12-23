export const TIMELINE = {
  TITLE_END: 0.07,
  SPIN_START: 0.07,
  SPIN_END: 0.65,
  BRAKE_AT: 0.49,
  LATCH_AT: 0.665,
  REVEAL_AT: 0.75,
  STAMP_AT: 0.778,
} as const;

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

export function getStartIndexForWinner(winnerIndex: number, cardCount: number): number {
  // Always begin offset so the initial frame feels alive and balanced.
  return (winnerIndex + 4) % cardCount;
}

export function computeTotalSteps(
  winnerIndex: number,
  startIndex: number,
  cardCount: number,
  durationSec: number
): number {
  // Integer number of card advances so the winner lands dead-center.
  const fullTurns = clamp(Math.round(durationSec * 0.55), 3, 5);
  const delta = ((winnerIndex - startIndex) % cardCount + cardCount) % cardCount;
  return fullTurns * cardCount + delta;
}

export interface RouletteFrameState {
  tNorm: number;
  tSec: number;
  titleAlpha: number;
  titleScale: number;
  carouselPosition: number; // Continuous index position across circular array
  rawAdvance: number; // 0..totalSteps
  totalSteps: number;
  crossedStep: number; // Integer count of center crossings
  isRevealed: boolean;
  revealProgress: number; // 0..1 across ~0.16s window starting at 75% T
  winnerScaleBoost: number; // 0 at rest, pops cleanly at 75% T with tiny rebound
  otherCardsDim: number; // 0 normally, 1 immediately after 75% T
  infoAlpha: number; // 0 before 75%, fades in crisply with impact
  infoOffsetY: number;
  framePulse: number; // Subtle selection frame highlight during suspense/reveal
  flicker: number; // Subtle <=3% light flicker
}

export function computeRouletteState(
  tSec: number,
  durationSec: number,
  winnerIndex: number,
  cardCount: number
): RouletteFrameState {
  const safeDur = Math.max(2, durationSec);
  const clampedSec = clamp(tSec, 0, safeDur);
  const tNorm = clampedSec / safeDur;

  const startIndex = getStartIndexForWinner(winnerIndex, cardCount);
  const totalSteps = computeTotalSteps(winnerIndex, startIndex, cardCount, safeDur);

  // 0 to 7%: title appears smoothly
  const titleT = clamp(tNorm / TIMELINE.TITLE_END, 0, 1);
  const titleAlpha = tNorm < TIMELINE.TITLE_END ? easeOutCubic(titleT) : 1;
  const titleScale = tNorm < TIMELINE.TITLE_END ? 0.94 + 0.06 * easeOutCubic(titleT) : 1;

  // 7% to 65%: spin and deceleration with exact quartic ease-out D*(1-(1-p)^4)
  let rawAdvance = 0;
  let rebound = 0;

  if (tNorm >= TIMELINE.SPIN_START && tNorm <= TIMELINE.SPIN_END) {
    const p = clamp(
      (tNorm - TIMELINE.SPIN_START) / (TIMELINE.SPIN_END - TIMELINE.SPIN_START),
      0,
      1
    );
    rawAdvance = totalSteps * (1 - Math.pow(1 - p, 4));
  } else if (tNorm > TIMELINE.SPIN_END) {
    rawAdvance = totalSteps;
    // 65% to 75%: minimal settle bounce and suspense
    const settleDur = Math.max(0.01, TIMELINE.REVEAL_AT - TIMELINE.SPIN_END);
    const u = clamp((tNorm - TIMELINE.SPIN_END) / settleDur, 0, 1);
    rebound = 0.065 * Math.sin(u * Math.PI * 2.5) * Math.exp(-u * 6.5);
  }

  const carouselPosition = startIndex + rawAdvance + rebound;
  const crossedStep =
    tNorm < TIMELINE.SPIN_START
      ? 0
      : tNorm >= TIMELINE.SPIN_END
        ? totalSteps
        : Math.floor(rawAdvance + 1e-6);

  // 75%: sudden impact reveal expanding over ~0.16s with small damped rebound
  const isRevealed = tNorm >= TIMELINE.REVEAL_AT;
  const revealWindowSec = 0.16;
  const timeSinceRevealSec = clampedSec - TIMELINE.REVEAL_AT * safeDur;

  let revealProgress = 0;
  let winnerScaleBoost = 0;
  let otherCardsDim = 0;
  let infoAlpha = 0;
  let infoOffsetY = 18;

  if (isRevealed) {
    revealProgress = clamp(timeSinceRevealSec / revealWindowSec, 0, 1);
    // Quick crisp expansion to target + slight impact overshoot (~0.045) settling nicely
    const expandBase = easeOutCubic(revealProgress);
    const overshoot =
      timeSinceRevealSec < 0.42
        ? 0.048 * Math.sin((timeSinceRevealSec / 0.16) * Math.PI) * Math.exp(-timeSinceRevealSec * 7.5)
        : 0;
    winnerScaleBoost = 0.16 * expandBase + overshoot;

    // Non-winning cards darken immediately
    otherCardsDim = clamp(timeSinceRevealSec / 0.055, 0, 1);

    // Reveal info appears decisively with the impact boom and holds solidly at 1.0
    const infoT = clamp(timeSinceRevealSec / 0.14, 0, 1);
    infoAlpha = 0.65 + 0.35 * easeOutCubic(infoT);
    infoOffsetY = (1 - easeOutCubic(infoT)) * 12;
  }

  // Suspense tightening between 65% and 75%
  let framePulse = 0;
  if (tNorm >= TIMELINE.SPIN_END && tNorm < TIMELINE.REVEAL_AT) {
    const s = (tNorm - TIMELINE.SPIN_END) / (TIMELINE.REVEAL_AT - TIMELINE.SPIN_END);
    framePulse = s * 0.6;
  } else if (isRevealed) {
    framePulse = 1 - clamp(timeSinceRevealSec / 0.35, 0, 1) * 0.35;
  }

  // Subtle projector light flicker (<= 3%)
  const flicker =
    (Math.sin(clampedSec * 23.7) * 0.45 +
      Math.sin(clampedSec * 57.3) * 0.35 +
      Math.sin(clampedSec * 11.1) * 0.2) *
    0.015; // range roughly [-0.015, +0.015] => max 3% peak-to-peak

  return {
    tNorm,
    tSec: clampedSec,
    titleAlpha,
    titleScale,
    carouselPosition,
    rawAdvance,
    totalSteps,
    crossedStep,
    isRevealed,
    revealProgress,
    winnerScaleBoost,
    otherCardsDim,
    infoAlpha,
    infoOffsetY,
    framePulse,
    flicker,
  };
}

/**
 * Exact mathematical timestamps (in seconds) when the wheel advances past
 * each integer card index k = 1..totalSteps under advance = D * (1 - (1 - p)^4).
 */
export function computeTickTimes(durationSec: number, totalSteps: number): number[] {
  const times: number[] = [];
  const spinDur = TIMELINE.SPIN_END - TIMELINE.SPIN_START;
  for (let k = 1; k <= totalSteps; k++) {
    const ratio = clamp(k / totalSteps, 0, 1);
    const p = 1 - Math.pow(1 - ratio, 0.25);
    const tNorm = TIMELINE.SPIN_START + p * spinDur;
    times.push(tNorm * durationSec);
  }
  return times;
}
