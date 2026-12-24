// Presentation timing only: no rewards, stamina costs or persistent state.
// First settle the grip, then a long raise, a 50ms impact and short recovery.
export const TOOL_ACTION = Object.freeze({ raise: 0.07, strike: 0.22, recover: 0.27, duration: 0.4 });
// The shovel is a foot press: the same wind-up and impact, then a longer push
// and lever-out.
export const DIG_ACTION = Object.freeze({ ...TOOL_ACTION, recover: 0.32, duration: 0.45 });
export const ANIMATED_TOOLS = Object.freeze(['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer', 'shovel']);

export function actionTiming(tool) {
  return tool === 'shovel' ? DIG_ACTION : TOOL_ACTION;
}

export function toolPose(elapsed = 0, reduced = false, tool = null) {
  if (reduced) return 0;
  const timing = actionTiming(tool);
  if (elapsed < timing.raise) return 0;
  if (elapsed < timing.strike) return 1;
  if (elapsed < timing.recover) return 2;
  return 3;
}
