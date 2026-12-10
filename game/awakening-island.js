// The concave side of each fallen buttress faces away from the parasite.
export const ABYSS_COVER=[[-5,9,2.1,1.3,1.83],[6,21,2.4,1.25,1.86],[-8,21,1.7,1.42,1.74]];
// Major shelves are also solid. They form the raised edges of the two wide routes.
export const ABYSS_LEDGES=[
  [-8,-33,5.8,3.8,1.4,-.17],[8,-29,6.1,3.3,1.8,.22],[-13,-24,5.1,4.0,2.2,-.26],
  [9,-20,6.9,3.6,2.65,.18],[-18,-14,6.8,4.4,2.9,.27],[15,-10,6.0,3.1,2.0,-.17],
  [-10,-1,5.8,3.2,2.1,-.28],[17,2,7.4,4.2,3.3,.16],[-16,9,6.9,4.0,3.25,.25],
  [19,19,6.5,3.7,2.8,-.25],[-15,22,6.2,4.5,2.25,.14],[6,31,7.3,3.9,3.5,.20]
];
// Metres in the same sea chart as HOME. The north berth faces the home channel.
export const ABYSS_SITE={
  id:'abyss',name:'Остров Пробуждения',x:94,z:104,w:30,d:45,h:2.7,
  outline:[1,.93,1.05,.94,.98,1.05,1,.95,.97,.92,1.03,.96,1,.93,1.06,1,.93,1.04,1,.98,1.01,.92,1.05,.95],
  berths:[['pier','Остров Пробуждения · лагерь',18,false,'stone',7]],
  buildings:[],patrol:[],wayposts:[],
  solids:[
    [0,17,2.1,2.15,.66],[-7,-22,2.5,3.55,1.95],[-3.25,-21.6,1.15,1.36,.74],
    [0,-7,1.68,.78,4.35],[-2.55,-7,.74,.57,1.58],
    [-3.1,3,1.3,1.55,3.75],[3.1,3,1.3,1.55,3.75],...ABYSS_COVER,
    ...ABYSS_LEDGES.map(([x,z,w,d,h])=>[x,z,w*.78,d*.73,h])
  ],
  landmarks:[[-16,-12,'wall'],[15,-17,'stone'],[-18,9,'wall'],[20,10,'stone'],[-16,22,'stone']],
  paths:[
    {width:2.8,points:[[0,-39],[0,-30],[-5,-22],[-7,-15],[-3,-7],[2,-3],[0,2],[0,9]]},
    {width:2.8,points:[[0,9],[-8,10],[-10,17],[-6,24],[4,24],[11,18],[9,9],[0,9]]},
    {width:2.5,points:[[9,9],[11,-4],[7,-13],[3,-24],[0,-30]]}
  ],
  hint:'Пирс у белых огней. Пройдите через лагерь, считывающую мачту и расколотую арку к Сердцу.'
};

const spot=(x,z)=>({x:ABYSS_SITE.x+x,y:ABYSS_SITE.h,z:ABYSS_SITE.z+z});
export const ABYSS_PLACES={
  camp:spot(-5,-22), relay:spot(-3,-7), gate:spot(0,3), core:spot(0,17),
  sources:[spot(-8,12),spot(8,12),spot(0,24)]
};
export const HEART_BODY={width:1.38,height:1.68,coreBase:2.24,coreCentre:.09};
export const riseOffset=rise=>-17*(1-Math.max(0,Math.min(1,Number(rise)||0)))**1.8;
