// One reusable, opaque, mipmapped enamel atlas. UV cells are shared by streamed rooms.
const stations = ['breaker','quarantine-radio','dynamo','selector','signal-radio'];
const faces = new Map();
let enamel;

const legends = [
  ['ФИДЕР II','ПРАЧЕЧНАЯ','ОТКЛ','ВКЛ'],
  ['ПРИЁМНИК Р-6','РАДИОРУБКА','0','24 V'],
  ['ДИНАМО Д-4','СУХОЙ ДОК','ХОД','ТОК'],
  ['ВЫБОР КАНАЛА','ПОЗЫВНОЙ','П','У'],
  ['ПЕЛЕНГАТОР','СИГНАЛЬНАЯ','0','1'],
];

function makeAtlas(T) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const c = canvas.getContext('2d');
  for (const [i, [title, room, low, high]] of legends.entries()) {
    c.save();
    c.translate(i % 2 * 512, Math.floor(i / 2) * 256);
    const enamel = c.createLinearGradient(0, 0, 360, 256);
    enamel.addColorStop(0, '#aeaa95');
    enamel.addColorStop(.46, '#ded5b8');
    enamel.addColorStop(1, '#a5a38d');
    c.fillStyle = enamel;
    c.fillRect(0, 0, 512, 256);
    c.strokeStyle = '#616151'; c.lineWidth = 3;
    c.strokeRect(10, 10, 492, 236);
    for (let n = 0; n <= 12; n++) {
      const angle = -.89 + n * 1.78 / 12;
      const radius = n % 3 === 0 ? 89 : 98;
      const x = Math.sin(angle), y = -Math.cos(angle);
      c.beginPath();
      c.moveTo(256 + x * radius, 123 + y * radius);
      c.lineTo(256 + x * 106, 123 + y * 106);
      c.lineWidth = n % 3 === 0 ? 4 : 2;
      c.stroke();
    }
    c.fillStyle = '#273330'; c.font = 'bold 21px Arial, sans-serif';
    c.fillText(low, 70, 109); c.fillText(high, 374, 109);
    c.fillRect(41, 157, 430, 2);
    c.font = 'bold 33px Arial, sans-serif'; c.fillText(title, 40, 200);
    c.font = 'bold 16px Arial, sans-serif'; c.fillText(room, 42, 228);
    c.fillRect(372, 209, 95, 22);
    c.fillStyle = '#dfd9bc'; c.font = '14px monospace'; c.fillText('ЛМ / 0' + (i + 1), 387, 225);
    c.restore();
  }
  return new T.CanvasTexture(canvas);
}

export function prepareInstrumentAtlas(T) {
  if (!enamel) {
    const map = makeAtlas(T);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    enamel = new T.MeshStandardMaterial({map, roughness:.68, metalness:.16});
    enamel.name = 'Островные приборы · шкалы на эмали';
  }
}

function dialFace(T, station) {
  const index = stations.indexOf(station);
  if (index < 0) return null;
  prepareInstrumentAtlas(T);
  if (!faces.has(station)) {
    const geometry = new T.PlaneGeometry(.514,.304);
    const uv = geometry.attributes.uv;
    for (let i=0;i<uv.count;i++) {
      const u = (index%2 + .008 + .984*uv.getX(i))/2;
      const v = (2-Math.floor(index/2) + .008 + .984*uv.getY(i))/3;
      uv.setXY(i,u,v);
    }
    faces.set(station,geometry);
  }
  return new T.Mesh(faces.get(station),enamel);
}

export function addInstrumentMarkings(T, detail, batch, stem, station, x, top, z, front) {
  const plate = dialFace(T, station);
  if (!plate) return;
  plate.name = 'Шкала · '+station;
  plate.position.set(x,top+.23,z+front*.173);
  plate.rotation.y = front<0 ? Math.PI : 0;
  detail.add(plate);
  if (station==='breaker' || station==='dynamo') {
    batch.box(x,top+.048,z+front*.158,.51,.035,.014,'warning');
  }

  // Two glazed cable entries rise from the cover. The insulated wire loops around the casing.
  for (const offset of [-.19,-.09]) {
    const px=x+front*offset;
    batch.shape(stem,'trim',px,top+.47,z+.05*front,.050,.064,.050);
    batch.shape(stem,'trim',px,top+.47,z+.05*front,.071,.013,.071);
    batch.shape(stem,'amber',px,top+.505,z+.05*front,.032,.024,.032);
  }
  const wire=[[-.19,.513],[-.20,.546],[-.234,.567],[-.280,.569],[-.320,.553],
    [-.345,.515],[-.352,.447],[-.354,.213],[-.367,.127],[-.405,.058],[-.422,.035]];
  for(let i=1;i<wire.length;i++) {
    const [ax,ay]=wire[i-1],[bx,by]=wire[i];
    const dx=front*(bx-ax),dy=by-ay;
    batch.box(x+front*(ax+bx)/2,top+(ay+by)/2,z+.05*front,
      .015,Math.hypot(dx,dy)+.005,.015,'ink',0,0,Math.atan2(-dx,dy));
  }
  batch.box(x-.35*front,top+.31,z+.05*front,.034,.027,.049,'iron');
}
