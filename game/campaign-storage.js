const PREFIX = 'silent-lighthouse-campaign-';
const MAIN = PREFIX + 'v3';
const RECOVERY = MAIN + '-recovery';
const BACKUP = MAIN + '-previous';
export const SAVE_VERSION = 3;
const validKey = raw => raw !== null && raw !== undefined;
const browserStorage = () => globalThis.window?.localStorage ?? globalThis.localStorage;

// Catch truncation and accidental partial writes before constructing the campaign.
function digest(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function decode(raw, version, validate) {
  if (!validKey(raw)) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (version === 1 && data.version !== 1 && data.version !== undefined) return null;
    if (version !== 1 && data.version !== version) return null;
    if (version < SAVE_VERSION) return data.day >= 1 ? data : null;
    if (typeof data.checksum !== 'string') return null;
    const { checksum, ...payload } = data;
    return digest(JSON.stringify(payload)) === checksum && validate(payload) ? payload : null;
  } catch { return null; }
}

const sessions = new WeakMap();

export function readCampaign(create, validate, supplied) {
  try {
    const storage = supplied ?? browserStorage();
    const main = storage.getItem(MAIN);
    const recovery = storage.getItem(RECOVERY);
    const mainData = decode(main, SAVE_VERSION, validate);
    const invalidMain = validKey(main) && !mainData;
    const key = invalidMain ? RECOVERY : MAIN;
    const raw = key === MAIN ? main : recovery;
    let data = mainData || decode(recovery, SAVE_VERSION, validate);
    let sourceRaw = mainData ? main : recovery;
    let note = invalidMain ? 'Основное сохранение повреждено или создано другой версией. Оригинал сохранён.' : '';
    if (!data) {
      sourceRaw = storage.getItem(BACKUP);
      data = decode(sourceRaw, SAVE_VERSION, validate);
      if (data) note += ' Открыта предыдущая контрольная точка.';
    }
    for (const version of [2, 1]) {
      if (data) break;
      const previous = storage.getItem(PREFIX + 'v' + version);
      data = decode(previous, version, validate);
      if (data) note += ' Перенесена кампания из версии ' + version + '.';
      else if (validKey(previous)) note += ' Старая запись v' + version + ' не читается. Оригинал сохранён.';
    }
    const campaign = create(data);
    campaign.storageNotice = note.trim();
    const beforeOutpost = data?.version === SAVE_VERSION && data.outpost == null ? sourceRaw : null;
    const beforeAwakening = data?.version === SAVE_VERSION && data.story == null ? sourceRaw : null;
    sessions.set(campaign, { storage, key, raw, main, beforeOutpost, beforeAwakening });
    return campaign;
  } catch {
    const campaign = create(null);
    campaign.storageNotice = 'Браузер закрыл доступ к сохранениям. Прогресс доступен в этой вкладке.';
    return campaign;
  }
}

export function storeCampaign(campaign, validate, supplied) {
  try {
    const storage = supplied ?? browserStorage();
    const main = storage.getItem(MAIN);
    const protect = validKey(main) && !decode(main, SAVE_VERSION, validate);
    const key = protect ? RECOVERY : MAIN;
    const current = key === MAIN ? main : storage.getItem(key);
    const session = sessions.get(campaign);
    if (session?.storage === storage && (session.key !== key || session.main !== main || session.raw !== current)) {
      campaign.storageNotice = 'В другой вкладке изменился прогресс. Для продолжения загрузите актуальную запись.';
      return false;
    }
    if (validKey(current) && session?.storage !== storage) {
      campaign.storageNotice = 'В этом профиле есть сохранение. Сначала загрузите его.';
      return false;
    }
    if (protect && validKey(current) && !decode(current, SAVE_VERSION, validate)) {
      const archive = RECOVERY + '-unreadable-' + digest(current);
      const previous = storage.getItem(archive);
      if (validKey(previous) && current !== previous) {
        campaign.storageNotice = 'Не удалось сохранить отдельную копию повреждённой записи.';
        return false;
      }
      storage.setItem(archive, current);
    }
    const payload = JSON.parse(JSON.stringify(campaign));
    if (!validate(payload)) {
      campaign.storageNotice = 'Текущее состояние не прошло проверку сохранения.';
      return false;
    }
    const next = JSON.stringify({ ...payload, checksum: digest(JSON.stringify(payload)) });
    if (session?.beforeAwakening && payload.story) {
      const original=session.beforeAwakening, archive=MAIN+'-before-awakening-'+digest(original);
      const previous=storage.getItem(archive);
      if(validKey(previous) && previous!==original) {
        campaign.storageNotice='Не удалось сохранить копию кампании до Пробуждения.';
        return false;
      }
      if(previous!==original) storage.setItem(archive,original);
    }
    // The rolling recovery point advances on every save. Preserve pre-overhaul bytes independently.
    if(session?.beforeOutpost && payload.outpost) {
      const original=session.beforeOutpost;
      const archive=MAIN+'-before-outpost-'+digest(original);
      const previous=storage.getItem(archive);
      if(validKey(previous) && previous!==original) {
        campaign.storageNotice='Не удалось сохранить отдельную копию исходной кампании.';
        return false;
      }
      if(previous!==original) storage.setItem(archive,original);
    }
    if (current && decode(current, SAVE_VERSION, validate) && current !== next) storage.setItem(BACKUP, current);
    storage.setItem(key, next);
    sessions.set(campaign, { storage, key, raw: next, main: protect ? main : next });
    campaign.storageNotice = protect ? 'Контрольная точка в запасной записи. Исходная запись сохранена.' : 'Контрольная точка записана.';
    return true;
  } catch {
    campaign.storageNotice = 'Записать не удалось. Проверьте доступ браузера к хранилищу и свободное место.';
    return false;
  }
}
