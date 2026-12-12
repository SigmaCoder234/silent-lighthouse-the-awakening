// Periodic, original surface recipes shared by the browser and the build tool.
export const SURFACE_SEED = 0x534c2026;

export const palette = Object.freeze({
  sea: '#233f4b', deep: '#142733', masonry: '#777c79', darkStone: '#464e50',
  plaster: '#b8b8a7', wood: '#92704e', darkWood: '#523e32', iron: '#48555c',
  rust: '#92543a', bronze: '#a68a4e', moss: '#465b43', sand: '#a29b80',
  warm: '#ffd49a', cool: '#789ca8', warning: '#a94439',
  oilContainer: '#af7450', paintedGrip: '#806e55',
});

const fract = value => value - Math.floor(value);
const bound = (value, limit = 1) => Math.max(0, Math.min(limit, value));
const lerp = (a, b, weight) => a + (b - a) * weight;
const wrap = (index, count) => (index % count + count) % count;
const cellEdge = (x, y) => Math.min(x, 1 - x, y, 1 - y);

function hash(x, y, seed) {
  let word = Math.imul(x + 37, 0x16831d93) ^ Math.imul(y + 59, 0x1b873593) ^ seed;
  word = Math.imul(word ^ (word >>> 15), 0x85ebca6b);
  return ((word ^ (word >>> 13)) >>> 0) / 4294967296;
}

function field(u, v, cols, rows, seed) {
  const x = u * cols;
  const y = v * rows;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const a = fract(x);
  const b = fract(y);
  const low = lerp(hash(wrap(i, cols), wrap(j, rows), seed), hash(wrap(i + 1, cols), wrap(j, rows), seed), a);
  const high = lerp(hash(wrap(i, cols), wrap(j + 1, rows), seed), hash(wrap(i + 1, cols), wrap(j + 1, rows), seed), a);
  return lerp(low, high, b);
}

function staggered(u, v, cols, rows, seed) {
  const y = v * rows;
  const row = Math.floor(y);
  const x = u * cols + (row % 2) * .5 + hash(0, row, seed) * .19;
  const col = wrap(Math.floor(x), cols);
  return {x:fract(x), y:fract(y), id:hash(col, row, seed)};
}

// The three channels describe pigment shade, accent coverage and height.
function ashlar(u, v, seed, rows = 5, cols = 4) {
  const stone = staggered(u, v, cols, rows, seed);
  const chip = Math.max(0, .13 - stone.x - stone.y) * .28;
  const edge = cellEdge(stone.x * .96 + .02, stone.y) - chip;
  const bevel = bound((edge - .017) * 40);
  const highlight = stone.y > .884 + stone.x * .031 && stone.y < .967 && stone.x > .05 && stone.x < .95;
  const cleft = stone.id > .79 && stone.y > .18 && stone.y < .57 &&
    Math.abs(stone.x - (.36 + stone.y * .24 + (stone.y > .39 ? .065 : 0))) < .013;
  const facets = stone.y > .44 + stone.x * .37 ? .06 : -.025;
  const pore=field(u,v,cols*5,rows*3,seed^799);
  const frost=bound((pore-.52)*4)*bound((.24-stone.y)*5);
  const spall=stone.id>.48 && stone.y<.14+.09*stone.id && Math.abs(stone.x-.27-stone.id*.37)<.05+.24*(1-stone.y*5);
  const grit = field(u,v,cols*19,rows*15,seed^472);
  const pits = bound((grit-.71)*6)*bound((.58-pore)*4);
  const grain = .13*(grit-.5) + .11*(pore-.5) - .16*pits;
  return [lerp(.55,.88+.24*stone.id+facets+(highlight?.13:0)-(cleft?.23:0)+.125*frost+(spall?-.13:0)+grain,bevel),
    (1-bevel)*.68+(spall?.25:0),bevel*(cleft?.66:spall?.70:1+grain)];
}

function boards(u, v, seed, rows = 7, seams = true) {
  const line = v * rows;
  const row = Math.floor(line);
  const across = fract(line);
  const tone = hash(0, row, seed);
  const along = fract(u + tone * .63);
  const edge = seams ? Math.min(across, 1 - across, along * 3, (1 - along) * 3) : .24;
  const sweep = .036 * Math.sin((u * 2 + tone) * Math.PI * 2);
  const dx = (along - .49) * 4.8, dy = across - (.38 + .22*tone);
  const radius = Math.sqrt(dx*dx + dy*dy);
  const grain = fract((across+sweep+.19*Math.exp(-radius*radius*8)) * (4+Math.floor(tone*4)));
  const strand = bound((.25-Math.min(grain,1-grain))*4);
  const summer = .5+.5*Math.cos((across+sweep)*Math.PI*4);
  const knot = tone < .53 && radius < .16;
  const bevel = bound((edge - .011) * 42);
  if(seams){
    const boltX=(Math.min(along,1-along)-.027)*rows;
    const boltY=Math.min(Math.abs(across-.27),Math.abs(across-.73));
    const bolt=Math.hypot(boltX,boltY);
    if(bolt<.053)return [Math.abs(boltX-.34*boltY)<.012?.33:.45,.10,.46];
    if(bolt<.084)return [.57+.29*boltY/.084,.31,.66];
  }
  const salt=field(u,v,11,rows,seed^13);
  const raised=bound((summer-.57)*2)*bound((salt-.42)*2.5);
  // Thin fibres curve around knots. Break them into short streaks so
  // adjacent boards don't read as a set of continuous parallel lines.
  const warp = across + sweep + .21*Math.exp(-radius*radius*9);
  const fibre = field(u,warp,12,23,seed^619);
  const split = bound((.09-Math.abs(fract(warp*14+.32*salt)-.5))*12)*bound((salt-.44)*4);
  const latewood=field(u,warp,29,71,seed^472);
  const check=bound((.042-Math.abs(fract(9*warp+.11*latewood)-.5))*28)*bound((fibre-.54)*5);
  const relief=.19*(fibre-.5)-.20*split+.082*(salt-.5)+.12*(latewood-.5)-.14*check;
  return [lerp(.48,.89+tone*.20+.052*summer-.125*strand-(knot?.17:0)+.094*raised+relief+
    (across>.89&&across<.955?.085:0),bevel),.56*(1-bevel),bevel*(knot?.70:.90+relief-.12*strand)];
}

function plaster(u, v, seed) {
  const body = field(u, v, 4, 3, seed);
  const wash=field(u,v,11,3,seed^321), lime=field(u,v,19,15,seed^912);
  const hairline=Math.abs(fract(4*u+v+.76*field(u,v,6,6,seed))-.5);
  const crack=bound((.019-hairline)*50)*bound((wash-.64)*5);
  const sand=field(u,v,103,91,seed^109);
  const grain=field(u,v,37,43,seed^229);
  const worn=bound((wash*.42+grain*.38+sand*.20-.66)*8);
  const fleck=bound((sand-.76)*7);
  const chip=bound((grain-.64)*6)*fleck;
  return [.91+.09*body+.075*lime+.074*(sand-.5)+.07*(grain-.5)-.14*crack-.18*chip,
    .22*bound((wash-.50)*2)+.29*crack+.25*worn,
    .62+.12*grain+.11*sand-.26*crack-.12*worn-.21*chip];
}

function stoneBands(u, v, seed) {
  const warp = field(u, v, 3, 5, seed) * .28;
  const layer = fract(v * 5 + warp + .085 * Math.sin(u * Math.PI * 2));
  const blocks = field(u, v, 6, 4, seed ^ 8);
  const fracture = layer < .075 && blocks > .28;
  const strata = layer < .24 ? -.06 : layer > .77 ? .10 : 0;
  return [.85 + .25 * blocks + strata - (fracture ? .14 : 0), blocks > .7 && layer < .46 ? .28 : 0,
    fracture ? .24 : .65 + strata];
}

// Twelve interlocking rock faces on a periodic tile. Each has its own plane
// of cleavage. Cracks and mineral fillings stop at the neighbouring face.
function makeCliffFaces(seed) {
  const faces = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
    const angle = (hash(col,row,seed^735)-.5)*2.65;
    faces.push({
      x:.12+.76*hash(col,row,seed), y:.13+.74*hash(col,row,seed^489),
      nx:Math.cos(angle), ny:Math.sin(angle), tone:hash(col,row,seed^319),
      mineral:hash(col,row,seed^515),
    });
  }
  return faces;
}

const cliffFaces = makeCliffFaces(SURFACE_SEED);

function cliffFracture(u,v,seed) {
  const fold=field(u,v,5,4,seed), erosion=field(u,v,17,13,seed^623);
  const x=u*4+.60*(fold-.5)+.19*(erosion-.5);
  const y=v*3+.69*(field(u,v,3,6,seed^119)-.5)+.17*(erosion-.5);
  const col=Math.floor(x), row=Math.floor(y);
  let nearest=Infinity, next=Infinity, face, dx=0, dy=0;
  for (let j=row-1; j<=row+1; j++) for (let i=col-1; i<=col+1; i++) {
    const site=cliffFaces[wrap(j,3)*4+wrap(i,4)];
    const sx=x-i-site.x, sy=y-j-site.y, distance=sx*sx+sy*sy;
    if (distance<nearest) {
      next=nearest; nearest=distance; face=site; dx=sx; dy=sy;
    } else if (distance<next) next=distance;
  }
  const edge=Math.sqrt(next)-Math.sqrt(nearest);
  const along=dx*face.nx+dy*face.ny, across=dy*face.nx-dx*face.ny;
  const grain=field(u,v,37,29,seed^953);
  // Open just parts of the joints. The neighbouring faces otherwise meet flush.
  const opening=bound((.41+.22*face.tone-.72*fold+.56*(erosion-.5))*4.3);
  const split=bound((.042-edge)*38)*opening;
  const lip=bound(1-Math.abs(edge-.059)*38)*opening;
  const inclined=across+.24*along+.07*(erosion-.5);
  const spall=inclined>.08 && inclined<.27+.11*(erosion-.5) && along>-.24+.22*(fold-.5);
  // A discontinuous mineral seam and a shorter branching hairline cross a facet.
  const trace=across-.16*along-.15*(erosion-.5)-.055*(grain-.5)+.24*(face.mineral-.5);
  const branch=trace+.39*along+.052;
  const length=bound((.37-Math.abs(along+.06))*12)*bound((edge-.022)*24);
  const vein=bound((.014-Math.abs(trace))*94)*length*bound((erosion-.26)*4.5);
  const hair=bound((.009-Math.abs(branch))*145)*length*bound((-along-.09)*11);
  const oxide=bound((.077-Math.abs(trace+.034))*19)*length*bound((face.mineral+erosion-.91)*2.7);
  const slip=field(u,v,7,9,seed^235)+.14*(grain-.5)+.07*(erosion-.5);
  const fissure=bound((.025-Math.abs(slip-.51))*50)*bound((.66-grain)*5)*bound((.63-fold)*5);
  const mica=bound((grain-.68)*5)*bound((erosion-.42)*3);
  const shade=.77+.29*face.tone+.14*(fold-.35)+.14*(erosion-.45)+.084*(grain-.5)+.09*along
    +(spall?.085:0)-.24*split+.095*lip+.44*vein-.12*hair-.17*fissure+.14*mica;
  return [Math.round(shade*40)/40,.22*oxide+.09*vein+.04*face.mineral,.68-.26*split+.09*lip+.12*grain-.075*fissure+.065*vein];
}

const fracturedSlate = [cliffFracture,'#535e64','#ac8969',512,.96,0,.68];

function coating(u, v, seed, limit = .72) {
  const body = field(u, v, 4, 5, seed);
  const edge = field(u, v, 8, 6, seed ^ 314);
  const spot = .68 * body + .32 * edge;
  const run = field(u,v,19,3,seed^915);
  const oxide = bound((spot+.07*(run-.5)-limit)*8);
  const feather = bound((spot+.07*(run-.5)-limit+.046)*9)-oxide;
  const scratch = edge>.61 && fract(v*13+.19*body)>.953;
  const streak=field(u,v,31,2,seed^210);
  const narrow=bound((streak-.63)*4)*bound((body-.41)*2.3);
  const pale=bound((streak-.58)*7)-bound((streak-.66)*7);
  const pitting=field(u,v,71,67,seed^623);
  const grain=(pitting-.5)*(.09+.19*oxide);
  return [.90+.15*body+feather*.16+(scratch?.14:0)-.14*narrow+.075*pale*edge+grain,
    bound(.87*oxide+.07*run+.34*narrow),.74-.28*oxide-.08*narrow-(scratch?.09:0)+grain];
}

function sailcloth(u,v,seed) {
  const [shade,stain,height]=softGoods(u,v,seed);
  const warp=Math.cos(u*Math.PI*48),weft=Math.cos(v*Math.PI*40);
  const weave=warp*weft;
  const stitchY=Math.abs(v-(.31+.027*Math.sin(2*Math.PI*u)));
  const seam=bound((.034-stitchY)*40);
  const stitch=stitchY<.010 && fract(u*22+.12)>.28;
  return [shade+.05*weave+.023*weft-.11*seam+(stitch?.23:0),stain+.10*seam,height+.10*weave-.12*seam];
}

function oiledHide(u,v,seed) {
  const hide=field(u,v,12,15,seed), bend=field(u,v,3,4,seed^853);
  const crease=Math.abs(fract(4*u+2*v+.42*bend)-.5);
  const seam=bound((.043-crease)*22);
  return [.86+.18*hide+.06*bend-.14*seam,.14*seam,.63+.19*hide-.22*seam];
}

function seaGlass(u,v,seed) {
  const streak=field(u,v,14,2,seed),salt=field(u,v,7,5,seed^317);
  return [.97+.047*streak,.21*bound((streak*.64+salt*.36-.62)*4),.72];
}

function rubber(u,v,seed) {
  const scuff=field(u,v,8,7,seed),ridge=Math.min(fract(v*14),1-fract(v*14));
  return [.94+.08*scuff-(ridge<.16?.075:0),scuff>.74?.19:0,ridge<.16?.56:.70];
}

function paintedBoards(u,v,seed) {
  const [wood,,height]=boards(u,v,seed,6);
  const peel=field(u,v,5,14,seed^553)*.68+field(u,v,9,21,seed^702)*.32;
  const brine=field(u,v,18,3,seed^33), edge=Math.min(fract(v*6),1-fract(v*6));
  const bare=bound((.12-edge)*10)*bound((brine-.48)*4);
  return [wood*.62+.39+.072*bound((brine-.65)*4),
    bound((peel-.63)*7)*.83+.18*(1-height)+.46*bare,height-.10*bare];
}

function softGoods(u, v, seed) {
  const fold = fract(v * 3 + .24 * field(u, v, 3, 5, seed));
  const stain = field(u, v, 5, 6, seed ^ 95);
  return [.84 + .20 * stain + (fold > .81 ? .09 : fold < .07 ? -.11 : 0), stain > .72 ? .18 : 0, .65];
}

function paper(u, v, seed) {
  const spots = field(u, v, 5, 7, seed);
  return [1.01 - .18 * bound((spots - .54) * 4), spots > .71 ? .27 : 0, .7];
}

function patchwork(u, v, seed) {
  const mass = field(u, v, 5, 5, seed);
  const variation = field(u, v, 9, 7, seed ^ 741);
  const cover = mass * .72 + variation * .28;
  const rim = cover > .68 && cover < .75;
  return [.93 + mass * .13 + (rim ? .08 : 0), cover > .74 ? .4 : cover < .35 ? .16 : 0, cover];
}

function coastalSoil(u,v,seed) {
  const loam=field(u,v,5,7,seed), needles=field(u,v,17,19,seed^7991);
  const cells=staggered(u,v,13,16,seed^11);
  const x=cells.x-.5, y=cells.y-.5;
  const shale=Math.abs(x+.33*y)*2.1+Math.abs(y)*3.3 < .23+.33*cells.id;
  const grit=shale?(y>0?.11:-.065):0;
  return [.79+.22*loam+.18*needles+grit, .22*bound(2*(.64-loam))+(shale?.23:0), .57+.17*needles+grit];
}

function corrugation(u,v,seed) {
  const rib=fract(u*12);
  const face=rib<.15 ? -.10 : rib<.39 ? .065 : rib<.87 ? .025 : -.055;
  const salt=field(u,v,5,4,seed);
  return [.94+face+.07*salt,salt>.74 ? .24 : 0,.5+face];
}

function veneer(u,v,seed) {
  const seams=fract(v*3), sheet=Math.floor(v*3);
  const grain=fract(6*seams+.21*Math.sin((u+hash(sheet,0,seed))*Math.PI*2));
  const head=fract(u+(sheet%2)*.5);
  const joint=Math.min(seams,1-seams,head,1-head)<.008;
  return [.95+.08*hash(sheet,0,seed)-(grain<.10 ? .07 : 0),joint ? .64 : 0,.8];
}

function ceramic(u,v,seed) {
  const x=u*8,y=v*8,edge=cellEdge(fract(x),fract(y));
  const pigment=hash(Math.floor(x),Math.floor(y),seed);
  return [.94+.08*pigment+(edge>.025 && edge<.046 ? .08 : 0),edge<.025 ? .88 : 0,.7];
}

function hazard(u,v,seed) {
  const lane=fract(4*(u+v)), scratch=field(u,v,8,7,seed);
  return [.91+.09*scratch,lane<.49 ? .94 : scratch>.75 ? .29 : .03,.7];
}

const recipes = Object.freeze({
  corrugation: [corrugation,'#a8b2ae','#936f5a',256,.86,.14],
  veneer: [veneer,'#c7a57c','#775e47',256,.92,0],
  ceramic: [ceramic,'#bdc9bf','#656c69',256,.71,.01],
  hazard: [hazard,'#d7ad59','#373b39',128,.9,.03],
  masonry: [ashlar, palette.masonry, '#4b5150', 256, .94, 0, .46],
  dressed: [plaster, '#898d86', '#59615b', 128, .95, 0],
  brick: [(u,v,s)=>ashlar(u,v,s,10,7), '#dba791', '#8e8175', 256, .97, 0],
  ground: [coastalSoil, '#e5e1d3', '#989071', 256, .99, 0],
  flags: [(u,v,s)=>ashlar(u,v,s,4,3), '#707979', '#40474a', 256, .91, 0, .48],
  ledge: [stoneBands, '#6d7166', palette.moss, 256, .97, 0],
  scree: [patchwork, palette.sand, '#646256', 256, .99, 0],
  slate: [stoneBands, palette.darkStone, '#51604f', 256, .96, 0],
  plaster: [plaster, palette.plaster, '#827b69', 256, .94, 0, .68],
  oak: [(u,v,s)=>boards(u,v,s,4,false), '#a6825f', palette.darkWood, 256, .81, 0, .44],
  deck: [boards, '#a68563', palette.darkWood, 256, .82, 0, .66],
  'painted-board': [paintedBoards,'#adbdac','#886d52',256,.72,.01,.46],
  bark: [stoneBands, '#645246', '#3e4134', 128, .99, 0],
  iron: [(u,v,s)=>coating(u,v,s,.63), '#8a9599', palette.rust, 128, .57, .39, .50],
  bronze: [coating, '#bda367', '#527b70', 128, .49, .73, .48],
  enamel: [(u,v,s)=>coating(u,v,s,.76), '#e3dfca', '#857259', 128, .54, .12, .32],
  hull: [(u,v,s)=>coating(u,v,s,.69), '#a1aaa5', palette.rust, 256, .64, .18, .43],
  glass: [seaGlass, '#edf0e7', '#9caeaa', 64, .24, .03],
  pitch: [rubber, '#bbb6a1', '#838177', 64, .83, 0],
  porcelain: [paper, '#f4e4c2', '#b6a58c', 64, .62, 0],
  ink: [paper, '#dad5bc', '#afa98b', 64, .98, 0],
  paper: [paper, '#e6d2a3', '#a88a5f', 128, .99, 0],
  cloth: [sailcloth, '#c7baa1', '#998975', 128, .93, 0],
  rope: [(u,v,s)=>boards(u,v,s,3,false), '#b7a481', '#66564a', 64, .98, 0],
  leather: [oiledHide, '#ae9881', '#705745', 128, .68, 0],
  skin: [patchwork, '#e5c1a0', '#ae8270', 128, .98, 0],
  hide: [patchwork, '#84988c', '#425e58', 256, .95, 0],
  foliage: [patchwork, '#708268', palette.moss, 64, .96, 0],
  reed: [softGoods, '#87936b', '#566448', 64, .98, 0],
});

export const surfaceIds = Object.freeze(Object.keys(recipes));
export const surfaceVariants = Object.freeze(['default', 'weathered']);

const rgb = hex => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
const coastalPigments=new Set(['masonry','brick','flags','deck','oak','rope','painted-board','hull','iron','bronze','enamel','cloth']);

function parameters(id, variant) {
  if (!Object.hasOwn(recipes, id)) throw new Error('Unknown surface family: ' + id);
  if (!surfaceVariants.includes(variant)) throw new Error('Unknown surface variant: ' + variant);
  const recipe = id==='slate' && variant==='weathered' ? fracturedSlate : recipes[id];
  const [sample, color, accent, baseSize, roughness, metalness, strength = 0] = recipe;
  // At the berth a single tile fills most of the view. Keep the larger
  // grid local to those planks, including their countersunk nail heads.
  const size=id==='deck' && variant==='weathered'?512:baseSize;
  const seed = [...id + '/' + variant].reduce((value, char) => Math.imul(value ^ char.charCodeAt(0), 0x01000193), SURFACE_SEED);
  return {sample, color:rgb(color), accent:rgb(accent), size, roughness, metalness, strength, seed, variant};
}

export function surfaceSample(id, u, v, variant = 'default') {
  const {sample, seed} = parameters(id, variant);
  return sample(fract(u), fract(v), seed);
}

const timber=new Set(['deck','oak','painted-board']);
const alloys=new Set(['iron','bronze','hull','enamel']);
const porous=new Set(['flags','masonry','plaster']);

export function renderSurfaceTile(id, variant = 'default') {
  const settings = parameters(id, variant);
  const {sample, size, seed, roughness, metalness, strength} = settings;
  const color = new Uint8ClampedArray(size * size * 4);
  const heights = strength ? new Float32Array(size * size) : null;
  const aged = variant === 'weathered';
  const wood=timber.has(id),metal=alloys.has(id);
  const finish=wood || metal || porous.has(id) || id==='slate' && aged ? new Uint8Array(color.length) : null;
  // Broad painted bands carry the weathering; the small palette leaves room in the
  // existing download budget for fasteners and chips without reducing tile resolution.
  const tones=coastalPigments.has(id)?28:64, accents=coastalPigments.has(id)?12:24;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u=(x+.5)/size,v=(y+.5)/size;
      const [value,accent,height]=sample(u,v,seed);
      const i = y * size + x;
      // Hand-mixed pigment bands keep the brushwork coherent at gameplay
      // distance and let the offline byte pack share long runs of equal color.
      let shade=Math.round(value*tones)/tones;
      const cover=Math.round((aged?Math.min(.95,accent*1.6):accent)*accents)/accents;
      if(finish){
        // Use the same height and pigment samples as the relief. Salt and
        // oxidised areas scatter light. Pools and burnished edges catch it.
        const streak=field(u,v,wood?5:27,wood?31:4,seed^207);
        const pool=field(u,v,6,6,seed^924);
        const cavity=bound((.83-height)*1.7);
        const film=bound((.61*pool+.39*streak+.23*cavity-.44)*4);
        const grain=bound((value-.83)*3);
        const gloss=metal ? (.55*grain+.31*streak)*(1-bound(cover*1.6)) :
          (.68*film+.23*cavity+.09*grain)*(wood?1:.64);
        const dark=metal?.055:wood&&aged?.22:.11;
        shade*=1-dark*film;
        finish[i*4]=255;
        finish[i*4+1]=Math.round(31*(1-gloss*(metal?.56:wood?.61:.52)))*8;
        finish[i*4+2]=metal ? Math.round(31*(1-.88*bound(cover*1.35)))*8 : 255;
        finish[i*4+3]=255;
      }
      for (let channel = 0; channel < 3; channel++) {
        color[i * 4 + channel] = lerp(settings.color[channel] * shade, settings.accent[channel], cover);
      }
      color[i * 4 + 3] = 255;
      if (heights) heights[i] = height;
    }
  }
  const normal = heights ? new Uint8ClampedArray(color.length) : null;
  if (normal) {
    const heightAt = (x, y) => heights[wrap(y, size) * size + wrap(x, size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const nx = heightAt(x - 1, y) - heightAt(x + 1, y);
        const ny = heightAt(x, y - 1) - heightAt(x, y + 1);
        const z = 127.5 / Math.hypot(nx, ny, 1);
        normal[i] = 127.5 + z * nx;
        normal[i + 1] = 127.5 + z * ny;
        normal[i + 2] = 127.5 + z;
        normal[i + 3] = 255;
      }
    }
  }
  return {color:new Uint8Array(color.buffer), finish, normal:normal && new Uint8Array(normal.buffer),
    size, seed, roughness, metalness, strength};
}
