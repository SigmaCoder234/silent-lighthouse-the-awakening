// One charge restores half of the rotation mechanism's available winding.
// Fuel comes from the same stores used by the boat and the lighthouse lamp.
export function reserveCapacity(state) {
  if (!state.upgrades.includes('stationDynamo')) return 0;
  return state.upgrades.includes('reserveBank') ? 2 : 1;
}

export function chargeReason(state, oil) {
  const capacity = reserveCapacity(state);
  if (!capacity) return 'Сначала установите станционную динамо-машину';
  if (state.reserveCharge >= capacity) return 'Резерв заряжен';
  if (oil < 6) return 'Нужен литр масла сверх дежурного запаса в 5 л';
  return '';
}

export function chargeStation(engine) {
  const state = engine.campaign.outpost;
  const stock = engine.stock();
  const reason = chargeReason(state, stock.oil);
  if (reason) {
    const full = reserveCapacity(state) > 0 && state.reserveCharge >= reserveCapacity(state);
    return {status:full ? 'idle' : 'blocked', text:reason};
  }
  stock.oil--;
  engine.applyStock(stock);
  state.reserveCharge++;
  return {status:'working', done:true, text:'Динамо зарядила резерв · '+state.reserveCharge+'/'+reserveCapacity(state)};
}

export function tickStationPower(engine) {
  const {world, expedition} = engine;
  const state = engine.campaign.outpost;
  if (!state.reserveCharge || expedition.morning || !world.beam.lampOn) return;
  const lighthouse = world.lighthouse;
  if (!(lighthouse.w <= .12) || lighthouse.activity === 'wind') return;
  // The domain clock ticks before manual input is consumed for this frame.
  if (engine.input?.repairGesture?.kind === 'winch' || engine.input?.windQueued || engine.pending?.windDelta) return;
  state.reserveCharge--;
  state.revision++;
  lighthouse.w = Math.min(1, lighthouse.w + .5);
  engine.survival.announce('Машинная · резервный привод поднял гирю прожектора', 4);
}
