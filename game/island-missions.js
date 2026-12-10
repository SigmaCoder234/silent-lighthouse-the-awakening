import {islandArchetype} from './island-threats.js';
// World flags use the same persistent, seed-scoped store as doors and latches.
// Mission progress is derived from actual switches, inventory and deposits.
const FUSE = 'quarantine/circuit/radio';
const PUMP = 'breakwater/circuit/signal';
const FORT_LOG = 'breakwater/fort-watch';
const TUNING = ['breakwater/dial/outer', 'breakwater/dial/lee'];
const CHANNELS = ['портовый', 'внешний', 'укрытый'];
const WARNINGS={
  blind:'На железе слышен каждый шаг. Уроненный груз отвлечёт Слепого от двери.',
  rooted:'На западной тропе есть пень с живыми корнями. Если древесина треснула, отступите.',
  diver:'У сухого дока ходит Водолаз. Слушайте шлем и заходите за каменную стену.',
};

export const ISLAND_MISSIONS = {
  pine: {
    title: 'Крепёж под навесом', rewardId: 'pine/shed/fixture-0/parts',
    risk: 'Рывок из-за сарая. Рыбачий дом даёт обход.', upgrade: 'Деталь для модернизации лодки',
  },
  quarantine: {
    title: 'Эфир лазарета', rewardId: 'quarantine/radio/fixture-0/chart',
    risk: 'Слухач идёт за звоном. Тихий путь ведёт за прачечной.', upgrade: 'Схема пеленгов для навигации',
  },
  breakwater: {
    title: 'Укрытый фарватер', rewardId: 'breakwater/signal/fixture-0/chart',
    risk: 'Смотрящий видит поперёк двора. Каменная стенка закрывает подход.', upgrade: 'Карта второго судового хода',
  },
};

function dial(world) {
  return world.opened.has(TUNING[1]) ? 2 : Number(world.opened.has(TUNING[0]));
}

export function islandMissionStatus(world, islandId) {
  const mission = ISLAND_MISSIONS[islandId];
  if (!mission) return null;
  const stages = islandId === 'pine' ? [
    [world.pocket.some(item => item?.id === 'pine/shed-key') || world.opened.has('pine/shed/fixture-0'), 'Забрать ключ под верстаком рыбного сарая', 'Верстак в дальнем левом углу. Посмотрите на полку и нажмите E.'],
    [world.opened.has('pine/shed/fixture-0'), 'Отпереть ящик в лодочном навесе', 'От сарая держитесь белых указателей. Ящик стоит в глубине навеса.'],
  ] : islandId === 'quarantine' ? [
    [world.opened.has(FUSE), 'Подать питание на радио из прачечной', 'Рубильник над сортировочным столом у северной стены. После щелчка отойдите от окон.'],
    [world.opened.has('quarantine/radio/fixture-0'), 'Принять пеленг на столе связиста', 'Радиорубка с мачтой стоит за лазаретом. Открытая дверь сокращает путь обратно.'],
  ] : [
    [world.opened.has(PUMP), 'Завести динамо в сухом доке', 'Маховик установлен у стола с ведомостью. Шум слышен во дворе.'],
    [world.notes.has(FORT_LOG), 'Найти частоту укрытого хода в форте', 'На столе дозорного лежит вахтенный журнал.'],
    [world.opened.has('breakwater/signal/fixture-0'), 'Настроить станцию и принять координаты', 'Переключатель каналов на полке у входа. Примите сообщение за столом сигнальщика.'],
  ];
  const extracted = world.deposited.has(mission.rewardId);
  const completed = extracted || [world.carried, ...world.pocket, ...world.cargo].some(item => item?.id === mission.rewardId);
  const dropped = world.collected.has(mission.rewardId) && !completed;
  const itemName = islandId === 'pine' ? 'деталь крепления' : 'схему пеленгов';
  stages.push([completed, (dropped ? 'Найти и подобрать ' : 'Забрать ') + itemName,
    dropped ? 'Находка осталась там, где вы положили груз. Подойдите к ней и нажмите E.' : 'Проверьте открытый ящик или рабочий стол.'],
    [extracted, 'Доставить находку на склад маяка', 'Вернитесь к своему причалу. На берегу у маяка нажмите F, чтобы выгрузить находки.']);
  const next = extracted ? -1 : completed ? stages.length - 1 : stages.findIndex(([done]) => !done);
  const [,objective,hint] = stages[next] ?? [true, 'Груз принят на складе маяка', mission.upgrade];
  const risk=WARNINGS[islandArchetype(world.awakeningCampaign,islandId)] ?? mission.risk;
  return { ...mission, risk, objective, hint, completed, extracted, step: next === -1 ? stages.length : next+1, total: stages.length };
}

export function capeRouteHint(world) {
  const { player } = world;
  const mission = islandMissionStatus(world, 'quarantine');
  if (mission.extracted) return null;
  const room = world.location().building?.id;
  if (mission.completed) {
    const dock = world.dockById(world.boat.mooredAt);
    if (!dock || dock.islandId !== player.zone) return null;
    if (world.nearBoat()) return world.destination === 'home'
      ? 'Курс на маяк проложен · E — сесть в лодку'
      : 'Обратный рейс · откройте M и выберите «Курс на маяк»';
    const dx = dock.foot.x - player.x, dz = dock.foot.z - player.z;
    const turn = player.yaw - Math.atan2(-dx, -dz);
    const ahead = Math.cos(turn);
    const side = ahead > .84 ? 'впереди' : ahead < -.84 ? 'позади' : Math.sin(turn) > 0 ? 'справа' : 'слева';
    return (room ? 'Выйдите на тропу · ' : '') + dock.label + ' ' + side + ' · до лодки ' + Math.round(Math.hypot(dx, dz)) + ' м';
  }
  if (mission.step === 1) return room === 'quarantine/wash'
    ? 'Щит фидера на столе у северной стены · удерживайте E у рубильника'
    : 'К прачечной · от пирса до развилки перед красным лазаретом, затем направо';
  if (mission.step === 2) {
    if (room === 'quarantine/radio') return 'Приёмник на столе у северной стены · удерживайте E';
    if (room === 'quarantine/wash') return 'К радиорубке · от южной двери прачечной по тропе к мачте';
    return 'К радиорубке · ищите мачту за красным лазаретом';
  }
  if (!world.collected.has(mission.rewardId) && !world.notes.has('quarantine/radio-pass')) {
    return 'У приёмника · E — прочитать пеленг, ещё раз E — взять схему';
  }
  return mission.objective + ' · E';
}

export function stationInteraction(world, entity) {
  switch (entity.station) {
    case 'breaker':
      return !world.opened.has(FUSE) ? { type: 'operate', text: 'Включить фидер радиорубки', result: 'Реле щёлкнуло. Приёмник в радиорубке запитан.', flag: FUSE, noise: .86 } : null;
    case 'quarantine-radio':
      if (!world.opened.has(FUSE) && !world.opened.has(entity.id)) return { type: 'blocked', text: 'Нет питания · фидер в прачечной', noise: 0 };
      return null;
    case 'dynamo':
      return !world.opened.has(PUMP) ? { type: 'operate', text: 'Раскрутить динамо', result: 'Динамо набрало обороты. Станция на склоне запитана.', flag: PUMP, noise: 1.15 } : null;
    case 'selector': {
      if (world.opened.has('breakwater/signal/fixture-0')) return null;
      if (!world.opened.has(PUMP)) return { type: 'blocked', text: 'Нет напряжения · динамо в сухом доке', noise: 0 };
      const current = dial(world);
      return { type: 'tune', text: 'Сменить канал · сейчас ' + CHANNELS[current], result: 'Стрелка на отметке «' + CHANNELS[(current+1)%3] + '»', noise: .26 };
    }
    case 'signal-radio':
      if (world.opened.has(entity.id)) return null;
      if (!world.opened.has(PUMP)) return { type: 'blocked', text: 'Нужен ток от динамо в сухом доке', noise: 0 };
      if (!world.notes.has(FORT_LOG)) return { type: 'blocked', text: 'Нужен позывной · прочтите журнал дозорного в форте', noise: 0 };
      if (dial(world) !== 2) return { type: 'static', text: 'Запросить ответ на канале «' + CHANNELS[dial(world)] + '»', result: 'Только треск. По журналу нужен укрытый канал. Селектор на полке у входа.', noise: .94 };
      return { type: 'operate', text: 'Принять координаты укрытого хода', flag: entity.id, result: 'Ответ принят. На стол вышла схема пеленгов.', noise: .52 };
    default: return null;
  }
}

export function operateStation(world, interaction) {
  if (interaction.type === 'tune') {
    const next = (dial(world) + 1) % 3;
    for (const flag of TUNING) world.opened.delete(flag);
    if (next) world.opened.add(TUNING[next-1]);
  } else if (interaction.flag) world.opened.add(interaction.flag);
}

export function stationReading(world, fixture) {
  if (fixture.station === 'selector') return dial(world);
  if (fixture.station === 'breaker' || fixture.station === 'quarantine-radio') return Number(world.opened.has(FUSE));
  if (fixture.station === 'dynamo' || fixture.station === 'signal-radio') return Number(world.opened.has(PUMP));
  return 0;
}
