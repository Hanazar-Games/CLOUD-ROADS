import { translate, type Language } from '../i18n/Localization';

// Short labels specific to wayfinding boards, indexed by game language.
const column = { en: 0, ja: 1, ko: 2, es: 3 };
const labels: Record<string, [string, string, string, string]> = {
  站前广场: ['Station plaza', '駅前広場', '역 광장', 'Plaza de la estación'],
  车库: ['Garage', '駐車場', '주차장', 'Garaje'],
  车站: ['Station', '駅', '역', 'Estación'],
  盘旋车道: ['Spiral ramp', '螺旋スロープ', '나선형 경사로', 'Rampa en espiral'],
  检票后换乘: ['Beyond gates', '改札内で乗換', '개찰 후 환승', 'Tras los tornos'],
  当前层: ['You are here', '現在階', '현재 층', 'Planta actual'],
  本站: ['You are here', '当駅', '현재 역', 'Está aquí'],
  公共电梯: ['Public lift', '一般用エレベーター', '공용 승강기', 'Ascensor público'],
  售票口: ['Tickets', 'きっぷ売り場', '매표소', 'Taquilla'],
  限高: ['Clearance', '高さ制限', '높이 제한', 'Altura máx.'],
  停车场: ['Parking', '駐車場', '주차장', 'Aparcamiento'],
  汽车升降台: ['Car lift', '自動車用リフト', '차량 리프트', 'Elevador de coches'],
  上客区: ['Pick-up', '乗車場', '승차장', 'Recogida'],
  下客区: ['Drop-off', '降車場', '하차장', 'Bajada'],
  航站楼: ['Terminal', 'ターミナル', '터미널', 'Terminal'],
  值机大厅: ['Check-in hall', 'チェックインロビー', '체크인 홀', 'Facturación'],
  航站楼换乘: ['Terminal transfer', 'ターミナル乗換', '터미널 환승', 'Conexión con la terminal'],
  接待厅: ['Reception', '受付', '안내 홀', 'Recepción'],
  进出站大厅: ['Main lobby', '中央ロビー', '중앙 로비', 'Vestíbulo principal'],
  大厅: ['Lobby', 'ロビー', '로비', 'Vestíbulo'],
  候车厅: ['Waiting hall', '待合室', '대합실', 'Sala de espera'],
  候车: ['Waiting', '待合', '대합실', 'Espera'],
  站台: ['Platform', 'ホーム', '승강장', 'Andén'],
  乘车: ['Boarding', '乗車', '승차', 'Embarque'],
  楼梯: ['Stairs', '階段', '계단', 'Escaleras'],
  扶梯: ['Escalator', 'エスカレーター', '에스컬레이터', 'Escalera mecánica'],
  电梯: ['Lift', 'エレベーター', '엘리베이터', 'Ascensor'],
  自助售票: ['Ticket machines', '券売機', '자동 발매기', 'Máquinas de billetes'],
  售票处: ['Tickets', 'きっぷ売り場', '매표소', 'Taquilla'],
  卫生间: ['Toilets', 'トイレ', '화장실', 'Aseos'],
  女: ['Women', '女性', '여성', 'Mujeres'],
  男: ['Men', '男性', '남성', 'Hombres'],
  旅客服务: ['Passenger services', '案内所', '고객 안내', 'Atención al viajero'],
  休息厅: ['Lounge', 'ラウンジ', '휴게실', 'Sala de descanso'],
  便利店: ['Market', 'コンビニ', '편의점', 'Tienda'],
  安检: ['Security', '保安検査', '보안 검색', 'Control de seguridad'],
  进站: ['Entrance', '入口', '입구', 'Entrada'],
  检票口: ['Ticket gates', '改札', '개찰구', 'Tornos'],
  出口: ['Exit', '出口', '출구', 'Salida'],
  出口导览: ['Exit guide', '出口案内', '출구 안내', 'Guía de salidas'],
  街面: ['Street level', '地上', '지상', 'Nivel de calle'],
  街道: ['Street', '通り', '거리', 'Calle'],
  站前路: ['Station Road', '駅前通り', '역앞길', 'Calle de la estación'],
  航港通勤型: ['Airport commuter', '空港通勤形', '공항 통근형', 'Cercanías del aeropuerto'],
  高原观景型: ['Highland panorama', '高原展望形', '고원 전망형', 'Panorámico de montaña'],
  磐岳电力: ['Panyue Electric', '磐岳電気機関車', '판웨 전기 기관차', 'Panyue eléctrica'],
  凌峰电力: ['Lingfeng Electric', '凌峰電気機関車', '링펑 전기 기관차', 'Lingfeng eléctrica'],
  远川内燃: ['Yuanchuan Diesel', '遠川ディーゼル', '위안촨 디젤', 'Yuanchuan diésel'],
  苍岭内燃: ['Cangling Diesel', '蒼嶺ディーゼル', '창링 디젤', 'Cangling diésel'],
  临港内燃: ['Lingang Diesel', '臨港ディーゼル', '린강 디젤', 'Lingang diésel'],
};

export function drawPlatformNumber(ctx: CanvasRenderingContext2D, number: number, floor: string, accent: string, language: Language) {
  ctx.fillStyle = '#e9f1ed';
  ctx.fillRect(0, 0, 480, 320);
  ctx.fillStyle = '#eca651';
  ctx.beginPath(); ctx.arc(393, 159, 41, 0, Math.PI * 2); ctx.fill();
  for (const [layer, color] of ['#97bdc0', '#558996', '#194358'].entries()) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 320);
    for (let x = 0; x <= 480; x += 16) {
      const ridge = 32 * Math.sin(x / 46 + layer * 4) + 10 * Math.cos(x / 17 + layer);
      ctx.lineTo(x, 201 + layer * 38 + ridge);
    }
    ctx.lineTo(480, 320);
    ctx.fill();
  }
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.arc(119, 123, 92, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 139px sans-serif';
  ctx.fillText(String(number), 119, 130, 140);
  ctx.fillStyle = '#163748';
  ctx.font = 'bold 58px sans-serif';
  ctx.fillText(floor, 299, 68);
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(stationSignText('站台', language), 299, 132, 150);
  ctx.fillStyle = '#f9f2d9';
  ctx.fillRect(0, 258, 480, 6);
  for (let x = 14; x < 475; x += 60) ctx.fillRect(x, 264, 6, 56);
  for (let i = 0; i < 4; i++) {
    const x = 103 + i * 70;
    ctx.fillStyle = '#fffdf0';
    ctx.beginPath(); ctx.roundRect(x, 229, 68, 26, 6); ctx.fill();
    ctx.fillStyle = '#194358';
    for (let j = 0; j < 5; j++) ctx.fillRect(x + 5 + j * 12, 234, 9, 10);
    ctx.fillStyle = accent; ctx.fillRect(x, 248, 68, 4);
  }
}

export function drawPlatformTitle(ctx: CanvasRenderingContext2D, name: string, number: number | 'T1', floor: string, accent: string, language: Language) {
  ctx.fillStyle = '#102d40';
  ctx.fillRect(0, 0, 960, 164);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 152, 164);
  ctx.fillRect(791, 0, 169, 164);
  ctx.fillStyle = '#f4faf6';
  const y = floor ? 19 : 42;
  ctx.beginPath(); ctx.roundRect(39, y, 74, 73, 16); ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillRect(47, y + 13, 58, 28);
  for (const x of [54, 98]) {
    ctx.beginPath(); ctx.arc(x, y + 56, 6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#f4faf6';
  ctx.fillRect(73, y + 13, 6, 28);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 43px sans-serif';
  if (floor) ctx.fillText(floor, 76, 128, 134);
  ctx.font = 'bold 94px sans-serif';
  ctx.fillText(String(number), 875, 61, 143);
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(stationSignText(number === 'T1' ? '航站楼' : '站台', language), 875, 132, 145);
  ctx.fillStyle = '#adcfda';
  ctx.font = '600 37px sans-serif';
  ctx.fillText(stationSignText(name, language === 'zh-CN' ? 'en' : 'zh-CN'), 471, 130, 585);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px sans-serif';
  ctx.fillText(stationSignText(name, language), 471, 59, 594);
}

export function drawPillarNumber(ctx: CanvasRenderingContext2D, number: number, floor: string, accent: string) {
  ctx.fillStyle = '#102d40';
  ctx.fillRect(0, 0, 128, 192);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 134, 128, 58);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 122px sans-serif';
  ctx.fillText(String(number), 64, 71, 110);
  ctx.font = 'bold 43px sans-serif';
  ctx.fillText(floor, 64, 166, 112);
}

export type PlatformGuide = '电梯' | '扶梯' | '楼梯';

export function drawPlatformGuide(ctx: CanvasRenderingContext2D, height: number, guide: PlatformGuide,
  floors: { waiting: string; lobby: string }, language: Language) {
  ctx.fillStyle = '#102d40';
  ctx.fillRect(0, 0, 600, height);
  ctx.fillStyle = '#087156';
  ctx.fillRect(411, 0, 189, height);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(0, height * .32);
  ctx.beginPath();
  ctx.moveTo(42, -31); ctx.lineTo(72, 0); ctx.lineTo(12, 0); ctx.fill();
  ctx.fillRect(35, -3, 14, 36);
  if (guide === '电梯') {
    ctx.beginPath(); ctx.roundRect(92, -32, 75, 67, 8); ctx.fill();
    ctx.fillStyle = '#102d40';
    for (const x of [100, 133]) ctx.fillRect(x, -24, 26, 59);
  } else if (guide === '扶梯') {
    ctx.beginPath(); ctx.arc(124, -22, 8, 0, 2 * Math.PI); ctx.fill();
    ctx.fillRect(116, -10, 16, 23);
    ctx.beginPath();
    ctx.moveTo(88, 18); ctx.lineTo(108, 18); ctx.lineTo(149, -23); ctx.lineTo(172, -23);
    ctx.lineTo(172, -8); ctx.lineTo(155, -8); ctx.lineTo(114, 33); ctx.lineTo(88, 33); ctx.fill();
  } else {
    for (let i = 0; i < 4; i++) ctx.fillRect(88 + i * 21, 21 - i * 16, 21, 12 + i * 16);
  }
  ctx.restore();
  const size = height > 140 ? 49 : 37;
  ctx.font = 'bold ' + size + 'px sans-serif';
  ctx.fillText(stationSignText(guide, language), 96, height * .78, 175);
  for (const [x, floor, label] of [[298, floors.waiting, '候车厅'], [505, floors.lobby, '出口']] as const) {
    ctx.font = 'bold ' + Math.round(height * .53) + 'px sans-serif';
    ctx.fillText(floor, x, height * .33, 166);
    ctx.font = 'bold ' + size + 'px sans-serif';
    ctx.fillText(stationSignText(label, language), x, height * .78, 176);
  }
}

type MapStop = { name: string; distance: number };

export function drawPlatformMap(ctx: CanvasRenderingContext2D, stops: (MapStop | undefined)[], accent: string, language: Language) {
  ctx.fillStyle = '#f5f8f2';
  ctx.fillRect(0, 0, 960, 180);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(stationSignText('本站', language), 480, 28, 255);
  for (const i of [0, 2]) {
    const stop = stops[i];
    if (!stop) continue;
    const km = (stop.distance / 1000).toFixed(1) + ' km';
    ctx.fillText(i === 0 ? '← ' + km : km + ' →', i === 0 ? 154 : 806, 28, 277);
    ctx.fillRect(i === 0 ? 154 : 480, 135, 326, 12);
  }
  for (const [i, stop] of stops.entries()) {
    if (!stop) continue;
    const here = i === 1, x = 154 + 326 * i;
    ctx.fillStyle = '#102d40';
    ctx.font = here ? 'bold 55px sans-serif' : 'bold 42px sans-serif';
    ctx.fillText(stationSignText(stop.name, language), x, 83, here ? 324 : 278);
    for (const [radius, color] of [[here ? 29 : 19, accent], [here ? 16 : 11, '#f5f8f2']] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, 141, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawStationLabel(context: CanvasRenderingContext2D, label: string, icon: boolean) {
  const x = icon ? 224 : 192, width = icon ? 296 : 372;
  context.font = 'bold 42px sans-serif';
  const measure = (text: string) => context.measureText(text).width;
  const length = measure(label);
  if (length > width * 1.6) {
    let rows = label.split(/\s+[·|]\s+|\s+(?=[↑↓←→]\s)/);
    if (rows.length !== 2) {
      const floor = label.match(/^[↑↓]\s+\dF(?:\/\w+)?(?=\s)/);
      const gap = floor?.[0].length ?? (rows.length > 2 ? label.indexOf(' ') : label.indexOf(' ', Math.floor(label.length * .4)));
      if (gap > 0) rows = [label.slice(0, gap), label.slice(gap + 1).trim()];
    }
    if (rows.length === 2) {
      const longest = Math.max(...rows.map(measure));
      context.font = 'bold ' + Math.max(24, Math.min(29, Math.round(46 * width / longest))) + 'px sans-serif';
      rows.forEach((text, i) => context.fillText(text, x, 20 + i * 33, width));
      return;
    }
  }
  if (length > width * 1.15) context.font = 'bold ' + Math.max(28, Math.round(48 * width / length)) + 'px sans-serif';
  context.fillText(label, x, 38, width);
}

export function stationSignText(source: string, language: Language) {
  if (language === 'zh-CN') return source;
  const index = column[language];
  const word = (text: string) => labels[text]?.[index] ?? translate(text, language);
  const train = /^(\d{2})\s+(.+)$/.exec(source);
  if (train) return train[1] + ' ' + word(train[2]);
  const platforms = /^站台\s+(.+?)\s+Platforms$/.exec(source);
  if (platforms) return ['Platforms', 'ホーム', '승강장', 'Andenes'][index] + ' ' + platforms[1];
  return source.replace(/\s+(?:Tickets|Women|Men|Gates|Road|Exit|Platform|Boarding|RAIL|WC)\b|\s*·\s*MARKET\b/g, '')
    .replace(/云海\d+站?|(\d+ 号站台)入口|[\u3400-\u9fff]+/g, (text, platform) => {
      if (platform) return translate(platform, language) + [' entrance', '入口', ' 입구', ' · Acceso'][index];
      return word(text === '出站' ? '出口' : text === '直梯' ? '电梯' : text === '休息' ? '休息厅' : text);
    }).replace(/ +/g, ' ');
}
