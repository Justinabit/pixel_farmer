// Crop Journal / collection log. Preserved through rebirth.

export function discover(state, cropId) {
  if (state.journal.discovered.includes(cropId)) return false;
  state.journal.discovered.push(cropId);
  return true;
}

export function harvestFirst(state, cropId) {
  if (state.journal.harvested.includes(cropId)) return false;
  state.journal.harvested.push(cropId);
  return true;
}

export function isDiscovered(state, cropId) {
  return state.journal.discovered.includes(cropId);
}

export function progress(data, state) {
  return {
    discovered: state.journal.discovered.length,
    harvested: state.journal.harvested.length,
    total: data.crops.length
  };
}
