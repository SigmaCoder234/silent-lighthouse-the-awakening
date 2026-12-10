// Metres from the nearest bound. Islands keep a navigational silhouette well
// beyond the range of their buildings and interiors.
export const DISTANCE_MODES=['minimum','veryLow','low','medium','high','ultra','custom'];
export const DISTANCE_LABELS={
  decor:'Мелкий декор', grass:'Трава', vegetation:'Растительность', rocks:'Камни',
  furniture:'Мебель', items:'Предметы', npc:'Персонажи', enemies:'Противники',
  buildings:'Здания', islands:'Острова и ориентиры', shadows:'Тени',
  particles:'Частицы', atmosphere:'Атмосферные эффекты',
};
const ranges={
  decor:      [10,20,30,50,80,150],
  grass:      [12,22,32,55,85,155],
  vegetation: [35,55,90,140,220,350],
  rocks:      [45,75,110,190,300,480],
  furniture:  [16,24,36,55,85,130],
  items:      [20,30,45,65,100,150],
  npc:        [40,55,75,100,150,220],
  enemies:    [50,65,90,125,175,250],
  buildings:  [60,100,150,250,400,700],
  islands:    [360,400,460,550,650,750],
  shadows:    [15,25,40,70,100,200],
  particles:  [18,30,42,65,150,200],
  atmosphere: [60,100,150,230,340,520],
};
const presets=Object.fromEntries(DISTANCE_MODES.slice(0,6).map((mode,index)=>
  [mode,Object.freeze(Object.fromEntries(Object.entries(ranges).map(([key,row])=>[key,row[index]])))]));
const scalable=['decor','grass','vegetation','rocks','furniture','shadows','particles','atmosphere'];

export function normalizeDistances(custom) {
  const result={};
  for(const key of Object.keys(ranges)){
    const value=custom?.[key];
    result[key]=Number.isFinite(value) ? Math.min(800,Math.max(1,Math.round(value))) : presets.high[key];
  }
  return result;
}

export function resolveDrawDistance(mode='high',custom,adaptiveScale=1) {
  const base=mode==='custom' ? normalizeDistances(custom) : presets[mode] ?? presets.high;
  if(!(adaptiveScale<1))return base;
  const result={...base}, scale=Math.max(.5,adaptiveScale);
  for(const key of scalable) result[key]=Math.max(1,Math.round(base[key]*scale));
  return result;
}
