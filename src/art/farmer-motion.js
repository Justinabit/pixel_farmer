// Shared authoring/runtime geometry. One stance advances six art pixels per
// frame: moving the planted boot back six pixels cancels that ground travel.
export const FOOT_TRAVEL = 6;
export const WALK_POSES = Object.freeze([
  { bounce: 0, left: 3, right: -3, leftLift: 0, rightLift: 2, arm: -1 },
  { bounce: -1, left: -3, right: 3, leftLift: 0, rightLift: 2, arm: 1 },
  { bounce: 0, left: -3, right: 3, leftLift: 2, rightLift: 0, arm: 1 },
  { bounce: -1, left: 3, right: -3, leftLift: 2, rightLift: 0, arm: -1 }
].map(Object.freeze));

export function walkFps(speed = 5.2, tile = 16) {
  return speed * tile / FOOT_TRAVEL;
}

// A long rest, a soft inhalation, and a brief blink rather than a metronome.
// Only upper-body pixels move; neither the sprite origin nor boots bob.
export function idlePose(seconds = 0, reduced = false, moving = false) {
  if (reduced || moving) return { breathe: 0, blink: false };
  const t = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const breath = t % 4.8;
  const blink = t % 5.7;
  return { breathe: breath >= 2.8 && breath < 4 ? -1 : 0,
    blink: blink >= 5.45 && blink < 5.58 };
}

export function handMotion(dir, frame, moving, breathe = 0) {
  if (!moving) return { x: 0, y: breathe };
  const pose = WALK_POSES[frame % 4];
  return { x: 0, y: pose.bounce + (dir === 'left' ? pose.arm : -pose.arm) };
}
