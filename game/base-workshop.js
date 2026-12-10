import { ISLAND_MISSIONS } from './island-missions.js';

export const BASE_MODULES = [
  { id: 'reserveTank', label: 'Запасной бак', description: 'Подключить дополнительный запас топлива для дальних рейсов.', materials: { parts: 1 } },
  { id: 'hold', label: 'Грузовая решётка', description: 'Пятое место в трюме. Сначала разгрузите его, чтобы снять решётку.', materials: { boards: 2, line: 1 } },
  { id: 'hullPlate', label: 'Обшивка ватерлинии', description: 'Защищает корпус при ударе о берег или пирс.', materials: { parts: 1, boards: 1 } },
  { id: 'propeller', label: 'Судовой редуктор', description: 'Новый винт даёт двигателю дополнительную тягу.', materials: { parts: 2 } },
  { id: 'workLight', label: 'Палубная фара', description: 'Освещает подход к причалу в тумане. Включается на борту.', materials: { wicks: 1, line: 1 } },
  { id: 'chainBeacon', label: 'Береговой створ', description: 'Восстановить пеленги трёх причалов и открыть свободную навигацию.', materials: {}, permanent: true },
];

const resourceNames = { oil: 'масло', wicks: 'фитиль', boards: 'доска', parts: 'деталь', line: 'трос' };
const stations = { pine: 'Сосновая бухта', quarantine: 'Карантинный мыс', breakwater: 'Волнорез' };

export function chartProgress(delta, active) {
  const recovered = new Set(delta.collected);
  const stops = Object.entries(stations).map(([id, label]) => ({ id, label, delivered: recovered.has(ISLAND_MISSIONS[id].rewardId) }));
  const completed = stops.filter(stop => stop.delivered).length;
  return { stops, completed, total: stops.length, ready: completed === stops.length, active };
}

export function moduleStatus(campaign, id, stores, cargoCount = 0) {
  const spec = BASE_MODULES.find(item => item.id === id);
  if (!spec) return { canBuy: false, owned: false, installed: false, reason: 'Неизвестный модуль', action: null };
  const owned = campaign.owned.includes(id), installed = campaign.installed.includes(id);
  const action = !owned ? 'purchase' : installed ? 'remove' : 'install';
  const label = action === 'purchase' ? 'Собрать' : action === 'remove' ? 'Снять' : 'Установить';
  const entries = Object.entries(spec.materials);
  const requirements = owned ? (installed ? 'Установлено' : 'Хранится в мастерской') :
    entries.map(([key, cost]) => resourceNames[key] + ' ' + (stores?.[key] ?? 0) + '/' + cost).join(', ');
  let reason = '';
  if (owned && spec.permanent) reason = 'Створ работает';
  else if (action === 'remove' && id === 'hold' && cargoCount > campaign.effects.cargoSlots-1) reason = 'Сначала освободите одно место в трюме';
  else if (!owned && spec.permanent && !campaign.routeProgress.ready) {
    const next = campaign.routeProgress.stops.find(stop => !stop.delivered);
    reason = 'Доставьте находку со следующего берега · ' + next.label;
  } else if (!owned) {
    const missing = entries.filter(([key, value]) => (stores?.[key] ?? 0) < value);
    if (missing.length) reason = 'На склад нужно ещё: ' + missing.map(([key, value]) =>
      resourceNames[key] + ' × ' + (value - (stores?.[key] ?? 0))).join(', ');
  }
  return { canBuy: !reason, owned, installed, reason, action, requirements, label };
}
