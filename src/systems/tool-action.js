// Presentation timing only: no rewards, stamina costs or persistent state.
// First settle the grip, then a long raise, a 50ms impact and short recovery.
export const TOOL_ACTION = Object.freeze({ raise: 0.07, strike: 0.22, recover: 0.27, duration: 0.4 });
export const ANIMATED_TOOLS = Object.freeze(['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer']);

export function toolPose(elapsed = 0, reduced = false) {
  if (reduced) return 0;
  if (elapsed < TOOL_ACTION.raise) return 0;
  if (elapsed < TOOL_ACTION.strike) return 1;
  if (elapsed < TOOL_ACTION.recover) return 2;
  return 3;
}
