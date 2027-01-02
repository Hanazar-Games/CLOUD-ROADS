import { parameterHelpMessages } from './ParameterHelpMessages';
import { graphicsHelpMessages } from './GraphicsHelpMessages';

export const interfaceMessages = `${graphicsHelpMessages}
${parameterHelpMessages}
机场立交俯瞰	Airport interchange view	空港インターチェンジ俯瞰	공항 나들목 조감도	Vista del enlace del aeropuerto
声音与混音	Sound and mixing	サウンドとミキシング	사운드 및 믹싱	Sonido y mezcla
背景音乐风格	Music style	BGM スタイル	배경 음악 스타일	Estilo de música
随机型	By aircraft	機種に合わせる	기종별	Según el avión
静谧巡航	Calm cruise	穏やかな巡航	잔잔한 순항	Crucero tranquilo
节奏飞行	Rhythmic flight	リズミカルな飛行	경쾌한 비행	Vuelo rítmico
全部飞行音效	All flight effects	飛行効果音全体	전체 비행 효과음	Todos los efectos de vuelo
飞机背景音乐音量	Flight music volume	飛行中の BGM 音量	비행 배경 음악 음량	Volumen de música de vuelo
飞机引擎与音效音量	Engine and flight effects volume	エンジンと飛行効果音の音量	엔진 및 비행 효과음 음량	Volumen del motor y los efectos de vuelo
发动机与喷流	Engine and jet	エンジンと噴流	엔진 및 제트 분사음	Motor y propulsión
风噪与气流	Wind and airflow	風切り音と気流	바람 및 기류	Viento y flujo de aire
跑道滚动与接地	Runway roll and touchdown	滑走と接地	활주 및 착륙	Rodaje y toma de contacto
座舱开关与机械	Cockpit switches and mechanisms	操縦席のスイッチと機械音	조종석 스위치 및 기계음	Interruptores y mecanismos de cabina
外部视角保留喷流与风声，驾驶舱内自动隔音。分项音量不影响失速和自动驾驶断开警报；全部飞行音效设为 0 会静音所有音效。	Jet and wind sounds are quieter in the cockpit. Individual levels do not affect stall or autopilot disconnect alerts. Set all flight effects to 0 to mute every effect.	機外の噴流音と風切り音は操縦席内で弱まります。個別の音量は失速と自動操縦解除の警報に影響しません。飛行効果音全体を 0 にするとすべての効果音が消えます。	조종석에서는 분사음과 바람 소리가 줄어듭니다. 개별 음량은 실속 및 자동 조종 해제 경보에 영향을 주지 않습니다. 전체 비행 효과음을 0으로 설정하면 모든 효과음이 꺼집니다.	En cabina se atenúan el viento y la propulsión. Los niveles individuales no afectan a las alertas de pérdida y desconexión del piloto automático. Pon todos los efectos de vuelo a 0 para silenciarlos.
暂停与离开页面时停止声音。警报暂时压低音乐。总音量、音乐和音效音量与地面共用，音乐风格和分项混音仅保留在本次飞行模式。	Audio stops when paused or in the background. Alerts briefly lower the music. Master, music and effects volumes are shared with ground mode. Music style and individual levels apply only to this flight session.	一時停止中やバックグラウンドでは音が止まり、警報中は音楽が小さくなります。マスター、音楽、効果音の音量は地上と共通です。音楽スタイルと個別の音量は今回の飛行中のみ有効です。	일시 정지하거나 페이지를 벗어나면 소리가 멈춥니다. 경보 중에는 음악이 작아집니다. 전체, 음악, 효과음 음량은 지상 모드와 공유합니다. 음악 스타일과 개별 음량은 이번 비행에만 적용됩니다.	El sonido se detiene al pausar o salir de la página. Las alertas bajan la música un momento. Los volúmenes general, de música y de efectos se comparten con el modo terrestre. El estilo y la mezcla individual solo se conservan en este vuelo.
总音量 {master}% · 音乐 {music}% · 音效 {sfx}%	Master {master}% · Music {music}% · Effects {sfx}%	マスター {master}% · 音楽 {music}% · 効果音 {sfx}%	전체 {master}% · 음악 {music}% · 효과음 {sfx}%	General {master}% · Música {music}% · Efectos {sfx}%
声音已静音，可用顶部按钮恢复。	Muted. Use the top button to enable sound.	消音中です。上部のボタンで解除できます。	음소거 상태입니다. 위쪽 버튼으로 해제하세요.	Sonido silenciado. Usa el botón superior para activarlo.
正在连接声音设备…	Connecting to the audio device…	オーディオ機器に接続中…	오디오 장치에 연결 중…	Conectando al dispositivo de audio…
声音已暂停。	Audio paused.	サウンドは一時停止中です。	소리가 일시 정지되었습니다.	Sonido en pausa.
声音设备尚未就绪，请重试。	Audio device not ready. Try again.	オーディオ機器の準備ができていません。再試行してください。	오디오 장치가 준비되지 않았습니다. 다시 시도하세요.	El dispositivo de audio aún no está listo. Vuelve a intentarlo.
重新启用声音	Enable sound again	音声を再度有効にする	소리 다시 켜기	Reactivar sonido
水面	Water surface	水面	수면	Superficie del agua
以起点机场为基准，负值表示水面低于机场。调高水位会淹没部分浅滩。	Negative values place the water below the starting airport. Raising the level submerges some shallows.	負の値は出発空港より低い水位です。水位を上げると浅瀬の一部が沈みます。	음수는 출발 공항보다 낮은 수위를 뜻합니다. 수위를 높이면 여울 일부가 잠깁니다.	Los valores negativos sitúan el agua por debajo del aeropuerto de salida. Al subir el nivel se inundan algunos bancos de arena.
无尽海洋中，占比越高，海岛越少。河道会随占比加宽，湖泊和海湾也会扩大。交通设施周围仍保留陆地。	In Endless ocean, higher coverage means fewer islands. Rivers widen and lakes and bays expand. Land remains around transport routes.	海洋では水域を増やすと島が減り、川幅が広がり、湖や湾も大きくなります。交通施設の周囲には陸地を残します。	바다에서 수역 비율을 높이면 섬이 줄어듭니다. 강폭이 넓어지고 호수와 만이 커집니다. 교통 시설 주변에는 육지가 남습니다.	Con mayor cobertura hay menos islas en Océano infinito. Los ríos se ensanchan y los lagos y bahías crecen. Se conserva terreno alrededor de las vías de transporte.
控制适合建造房屋的水岸地块中有多少会生成建筑。设为 0% 可关闭滨水建筑。	Sets the share of suitable waterfront plots to build on. Set to 0% to disable waterfront buildings.	建築可能な水辺の区画に建物を配置する割合です。0% で水辺の建物を無効にします。	건축 가능한 물가 부지에 건물을 배치할 비율입니다. 0%로 설정하면 수변 건물이 사라집니다.	Determina la proporción de parcelas aptas junto al agua que se edifican. Con 0% no se generan edificios costeros.
控制鸟鸣、虫鸣、沿岸浪声和服务区环境声。浪声随离岸距离和高度减弱。	Controls birds, insects, surf and rest area ambience. Waves fade with altitude and distance from shore.	鳥や虫の声、波音、サービスエリアの環境音を調整します。波音は岸からの距離や高度に応じて弱まります。	새와 곤충 소리, 파도 소리, 휴게소 환경음을 조절합니다. 해안에서 멀어지거나 고도가 높아지면 파도 소리가 약해집니다.	Controla las aves, los insectos, las olas y el sonido de las áreas de servicio. Las olas se atenúan con la altura y la distancia a la orilla.
棕榈海城 · 滨海大道	Palm City · Seafront avenue	ヤシの街 · 海岸通り	야자수 도시 · 해안 대로	Ciudad de palmeras · Paseo marítimo
滨水城区密度	Waterfront building density	水辺の市街地密度	수변 시가지 밀도	Densidad urbana costera
无尽海洋	Endless ocean	果てしない海	끝없는 바다	Océano infinito
无尽海洋 · 跨海公路	Endless ocean · Sea highway	果てしない海 · 海上道路	끝없는 바다 · 해상 고속도로	Océano infinito · Autopista marítima
群岛漫游 · 景观大道	Island drive · Scenic avenue	島めぐり · 並木道	군도 여행 · 경관 대로	Ruta por las islas · Avenida panorámica
相对机场水位	Water level relative to airport	空港基準の水位	공항 기준 수위	Nivel del agua respecto al aeropuerto
水域占比目标	Target water coverage	水域の目標比率	목표 수역 비율	Cobertura de agua objetivo
提高占比会加宽河道、扩大湖湾、减少海岛。道路、机场和铁路保留陆地，实际占比随地形变化。	Higher coverage widens rivers, expands lakes and bays and reduces islands. Roads, airports and railways keep dry land. Actual coverage varies with terrain.	比率を上げると川幅や湖、湾が広がり、島が減ります。道路・空港・鉄道には陸地を確保するため、実際の比率は地形によって変わります。	비율을 높이면 강, 호수와 만이 넓어지고 섬이 줄어듭니다. 도로, 공항, 철도는 육지에 남으며 실제 비율은 지형에 따라 달라집니다.	Una mayor cobertura ensancha los ríos, amplía lagos y bahías y reduce las islas. Las vías y aeropuertos conservan terreno seco. La cobertura real varía según el relieve.
湖畔花径 · 景观大道	Lakeside blooms · Avenue	湖畔の花道 · 並木道	호숫가 꽃길 · 대로	Flores del lago · Avenida
海岸公路 · 高速	Coastal highway	海岸高速道路	해안 고속도로	Autopista costera
水岸地形	Shoreline	水辺の地形	수변 지형	Paisaje costero
曲流阶地 · 景观大道	River terraces · Scenic avenue	蛇行河川と段丘 · 景観大通り	곡류 하안단구 · 경관 대로	Terrazas fluviales · Avenida panorámica
冰川峡谷 · 山路	Glacial valley · Mountain road	氷河谷 · 山道	빙하 계곡 · 산길	Valle glaciar · Carretera de montaña
千湖原野 · 混合地貌	Land of lakes · Mixed terrain	湖沼の原野 · 複合地形	호수의 들판 · 혼합 지형	Tierra de lagos · Terreno mixto
河谷阶地	River terraces	河岸段丘	하안단구	Terrazas fluviales
冰川峡谷	Glacial valley	氷河谷	빙하 계곡	Valle glaciar
曲流与沙洲	Meandering river and sandbars	蛇行する川と砂州	굽이치는 강과 모래톱	Río sinuoso y bancos de arena
无水岸	No shoreline	水辺なし	수변 없음	Sin costa
湖泊与花岸	Lakes and wildflowers	湖と花岸	호수와 들꽃	Lagos y flores silvestres
海湾与沙滩	Bays and beaches	入り江と砂浜	만과 해변	Bahías y playas
传送机场	Teleport to airport	空港へ移動	공항으로 이동	Ir al aeropuerto
正线回机场	Main line to airport	本線から空港へ	본선에서 공항으로	Vía principal al aeropuerto
仅生成正线与机场接轨线	Main line and airport links only	本線と空港連絡線のみ	본선과 공항 연결선만 생성	Solo vía principal y enlaces al aeropuerto
开启后取消站间侧线、会车线、车辆段及沿线车场，保留正线车站和机场总站。	Keeps mainline stations and the airport terminal. Omits sidings, passing loops and depots.	本線の駅と空港駅を残し、側線、交換線、車両基地を省きます。	본선 역과 공항역은 유지하고 측선, 교행선과 차량기지는 제외합니다.	Conserva las estaciones principales y la terminal del aeropuerto. Omite vías auxiliares, apartaderos y depósitos.
机场道岔间距	Airport turnout spacing	空港分岐器の間隔	공항 분기기 간격	Distancia entre desvíos del aeropuerto
铁路隧道外轨中心至侧墙	Rail tunnel outer track centre to wall	鉄道トンネル外側線の中心から側壁まで	철도 터널 외측 선로 중심에서 측벽까지	Del eje de la vía exterior a la pared del túnel ferroviario
铁路隧道灯距	Rail tunnel light spacing	鉄道トンネルの照明間隔	철도 터널 조명 간격	Distancia entre luces del túnel ferroviario
选择「正线回机场」可沿接入线返回所选站台。驾驶中点「直达机场」自动进站，必要时先停车换向。	Choose Main line to airport to return to the selected platform. Use Airport express while driving for automatic arrival. Stop to reverse when needed.	「本線から空港へ」で指定ホームに戻れます。運転中は「空港直行」で自動入駅。必要に応じて停車して折り返します。	본선에서 공항으로 출발하면 선택한 승강장에 도착합니다. 운전 중 공항 직행을 누르면 자동으로 진입합니다. 필요하면 정차 후 방향을 바꾸세요.	Selecciona Vía principal al aeropuerto para volver al andén elegido. Pulsa Directo al aeropuerto para entrar automáticamente. Detente para invertir la marcha si es necesario.
中央航站楼 · 正线始发	Central terminal · Main line	中央ターミナル・本線始発	중앙 터미널 · 본선 출발	Terminal central · Línea principal
中央航站楼	Central terminal	中央ターミナル	중앙 터미널	Terminal central
直达航站楼	To terminal	ターミナル直行	터미널 직행	Ir a la terminal
航站楼方向	To terminal	ターミナル方面	터미널 방면	Hacia la terminal
2F 大厅 ↔ 街面	2F Lobby ↔ Street	2F ロビー ↔ 地上	2F 로비 ↔ 지상	Vestíbulo 2F ↔ Calle
2F 大厅 · 街面	2F Lobby · Street level	2F ロビー · 地上	2F 로비 · 지상	Vestíbulo 2F · Nivel de calle
站前广场	Station plaza	駅前広場	역 광장	Plaza
街面	Street	地上	지상	Calle
汽车升降台	Car lift	自動車用リフト	차량 리프트	Elevador de coches
↑ 上行	↑ Up	↑ 上り	↑ 위로	↑ Subir
↓ 下行	↓ Down	↓ 下り	↓ 아래로	↓ Bajar
原层离开	Step out	この階で降りる	현재 층에서 내리기	Salir aquí
轿厢内 · 请选择楼层	Inside lift · Choose a floor	乗車中 · 行き先階を選択	탑승 중 · 층 선택	En el ascensor · Elige una planta
已呼叫电梯 · 正在进厢	Lift called · Boarding	呼び出し済み · 乗り込み中	호출 완료 · 탑승 중	Ascensor llamado · Entrando
站前广场 · 出租车接送 · 车库 B1 / B2	Station plaza · Taxi bays · Parking B1 / B2	駅前広場 · タクシー乗降場 · 駐車場 B1 / B2	역 광장 · 택시 승하차장 · 주차장 B1 / B2	Plaza · Taxis · Aparcamiento B1 / B2
站前广场 · 出租车接送 · 车库 B3 / B4	Station plaza · Taxi bays · Parking B3 / B4	駅前広場 · タクシー乗降場 · 駐車場 B3 / B4	역 광장 · 택시 승하차장 · 주차장 B3 / B4	Plaza · Taxis · Aparcamiento B3 / B4
乘电梯到站前广场	Lift to station plaza	駅前広場へ	역 광장으로 이동	Ascensor a la plaza
电梯运行中 · 前往站前广场	Lift in motion · Station plaza	移動中 · 駅前広場	이동 중 · 역 광장	En movimiento · Plaza
车库 B1 · 乘直梯前往广场或售票口	Garage B1 · Lift to plaza or tickets	駐車場 B1 · エレベーターで広場・きっぷ売り場へ	주차장 B1 · 승강기로 광장 또는 매표소 이동	Garaje B1 · Ascensor a la plaza o taquilla
车库 B3 · 乘直梯前往广场或售票口	Garage B3 · Lift to plaza or tickets	駐車場 B3 · エレベーターで広場・きっぷ売り場へ	주차장 B3 · 승강기로 광장 또는 매표소 이동	Garaje B3 · Ascensor a la plaza o taquilla
乘电梯到车库 B1	Lift to garage B1	駐車場 B1 へ	주차장 B1 이동	Ascensor al garaje B1
乘电梯到车库 B3	Lift to garage B3	駐車場 B3 へ	주차장 B3 이동	Ascensor al garaje B3
电梯运行中 · 前往车库 B1	Lift in motion · Garage B1	移動中 · 駐車場 B1	이동 중 · 주차장 B1	En movimiento · Garaje B1
电梯运行中 · 前往车库 B3	Lift in motion · Garage B3	移動中 · 駐車場 B3	이동 중 · 주차장 B3	En movimiento · Garaje B3
车库 B2 · 乘直梯前往广场或售票口	Garage B2 · Lift to plaza or tickets	駐車場 B2 · エレベーターで広場・きっぷ売り場へ	주차장 B2 · 승강기로 광장 또는 매표소 이동	Garaje B2 · Ascensor a la plaza o taquilla
车库 B4 · 乘直梯前往广场或售票口	Garage B4 · Lift to plaza or tickets	駐車場 B4 · エレベーターで広場・きっぷ売り場へ	주차장 B4 · 승강기로 광장 또는 매표소 이동	Garaje B4 · Ascensor a la plaza o taquilla
乘电梯到车库 B2	Lift to garage B2	駐車場 B2 へ	주차장 B2 이동	Ascensor al garaje B2
乘电梯到车库 B4	Lift to garage B4	駐車場 B4 へ	주차장 B4 이동	Ascensor al garaje B4
电梯运行中 · 前往车库 B2	Lift in motion · Garage B2	移動中 · 駐車場 B2	이동 중 · 주차장 B2	En movimiento · Garaje B2
电梯运行中 · 前往车库 B4	Lift in motion · Garage B4	移動中 · 駐車場 B4	이동 중 · 주차장 B4	En movimiento · Garaje B4
乘电梯到车站 B1 售票口	Lift to station B1 · Tickets	駅 B1 きっぷ売り場へ	역 B1 매표소 이동	Ascensor a la estación B1 · Taquilla
电梯运行中 · 前往车站 B1 售票口	Lift in motion · Tickets B1	移動中 · B1 きっぷ売り場	이동 중 · B1 매표소	En movimiento · Taquilla B1
乘电梯到车站 2F 售票口	Lift to station 2F · Tickets	駅 2F きっぷ売り場へ	역 2F 매표소 이동	Ascensor a la estación 2F · Taquilla
电梯运行中 · 前往车站 2F 售票口	Lift in motion · Tickets 2F	移動中 · 2F きっぷ売り場	이동 중 · 2F 매표소	En movimiento · Taquilla 2F
乘电梯到M 候车厅	Lift to M · Waiting hall	M 待合室へ	M 대합실로 이동	Ascensor a M · Sala de espera
乘电梯到1F 候车厅	Lift to 1F · Waiting hall	1F 待合室へ	1F 대합실로 이동	Ascensor a 1F · Sala de espera
乘电梯到1F 站台	Lift to 1F · Platform	1F ホームへ	1F 승강장으로 이동	Ascensor a 1F · Andén
乘电梯到B1 站台	Lift to B1 · Platform	B1 ホームへ	B1 승강장으로 이동	Ascensor a B1 · Andén
乘电梯到2F 大厅	Lift to 2F · Lobby	2F ロビーへ	2F 로비로 이동	Ascensor a 2F · Vestíbulo
乘电梯到街面	Lift to street level	地上へ	지상으로 이동	Ascensor a la calle
电梯运行中 · 前往M 候车厅	Lift in motion · M Waiting hall	移動中 · M 待合室	이동 중 · M 대합실	En movimiento · M Sala de espera
电梯运行中 · 前往1F 候车厅	Lift in motion · 1F Waiting hall	移動中 · 1F 待合室	이동 중 · 1F 대합실	En movimiento · 1F Sala de espera
电梯运行中 · 前往1F 站台	Lift in motion · 1F Platform	移動中 · 1F ホームへ	이동 중 · 1F 승강장	En movimiento · 1F Andén
电梯运行中 · 前往B1 站台	Lift in motion · B1 Platform	移動中 · B1 ホームへ	이동 중 · B1 승강장	En movimiento · B1 Andén
电梯运行中 · 前往2F 大厅	Lift in motion · 2F Lobby	移動中 · 2F ロビーへ	이동 중 · 2F 로비	En movimiento · 2F Vestíbulo
电梯运行中 · 前往街面	Lift in motion · Street level	移動中 · 地上へ	이동 중 · 지상	En movimiento · Calle
2F 进出站大厅 · 请从安检门通过	2F Lobby · Walk through security	2F ロビー · 検査ゲートを通ってください	2F 로비 · 보안 검색대를 통과하세요	2F Vestíbulo · Pasa por el control
进站 · 乘直梯或走两侧楼梯到 2F 大厅	Entrance · Take the lift or side stairs to the 2F lobby	入口 · エレベーターか両側の階段で2Fロビーへ	입구 · 승강기나 양쪽 계단으로 2F 로비로 이동하세요	Entrada · Sube al vestíbulo de 2F en ascensor o por las escaleras laterales
1F 站台 · 出站请上 2F 出闸	1F Platform · Exit via the gates on 2F	1F ホーム · 出口は2Fの改札へ	1F 승강장 · 2F 개찰구로 나가세요	1F Andén · Salida por los tornos de 2F
B1 站台 · 出站请上 2F 出闸	B1 Platform · Exit via the gates on 2F	B1 ホーム · 出口は2Fの改札へ	B1 승강장 · 2F 개찰구로 나가세요	B1 Andén · Salida por los tornos de 2F
请从安检门通过	Walk through the security scanner	検査ゲートを通ってください	보안 검색대를 통과하세요	Pasa por el control de seguridad
安检通过 · 请沿通道检票	Security cleared · Continue to the ticket gates	検査完了 · 改札へ進んでください	검색 완료 · 개찰구로 이동하세요	Control superado · Sigue hasta los tornos
M 候车厅 · 请上 2F 出闸	M Waiting hall · Go up to the exit gates on 2F	M 待合室 · 出口は2Fの改札へ	M 대합실 · 2F 개찰구로 나가세요	M Sala de espera · Salida por 2F
1F 候车厅 · 请上 2F 出闸	1F Waiting hall · Go up to the exit gates on 2F	1F 待合室 · 出口は2Fの改札へ	1F 대합실 · 2F 개찰구로 나가세요	1F Sala de espera · Salida por 2F
M 候车厅 · 沿两端站台入口下至 1F	M Waiting hall · Platforms at both ends, down to 1F	M 待合室 · 両端の入口から1Fホームへ	M 대합실 · 양쪽 끝에서 1F 승강장으로	M Sala de espera · Acceso al andén por ambos extremos
1F 候车厅 · 沿两端站台入口下至 B1	1F Waiting hall · Platforms at both ends, down to B1	1F 待合室 · 両端の入口からB1ホームへ	1F 대합실 · 양쪽 끝에서 B1 승강장으로	1F Sala de espera · Acceso al andén por ambos extremos
2F 出站 · 沿绿色指引前往出口	2F · Follow green signs to the exits	2F · 緑の案内に従い出口へ	2F · 녹색 표지판을 따라 출구로	2F · Sigue las señales verdes
2F 出站 · 请先出闸	2F · Pass through the exit gates	2F · 出場改札へ	2F · 개찰구로 나가세요	2F · Pasa por los tornos de salida
2F 检票口 · 下至 M 候车厅或 1F 站台	2F Gates · Down to M waiting hall or 1F platforms	2F 改札 · M 待合室、1F ホームへ	2F 개찰구 · M 대합실 또는 1F 승강장으로	2F Tornos · Baja a la sala de M o al andén de 1F
2F 检票口 · 下至 1F 候车厅或 B1 站台	2F Gates · Down to 1F waiting hall or B1 platforms	2F 改札 · 1F 待合室、B1 ホームへ	2F 개찰구 · 1F 대합실 또는 B1 승강장으로	2F Tornos · Baja a la sala de 1F o al andén de B1
B1 大厅 ↔ 街面	B1 Lobby ↔ Street	B1 ロビー ↔ 地上	B1 로비 ↔ 지상	Vestíbulo B1 ↔ Calle
B1 大厅 · 街面	B1 Lobby · Street level	B1 ロビー · 地上	B1 로비 · 지상	Vestíbulo B1 · Nivel de calle
乘电梯到B2 候车厅	Lift to B2 · Waiting hall	B2 待合室へ	B2 대합실로 이동	Ascensor a B2 · Sala de espera
乘电梯到B5 站台	Lift to B5 · Platform	B5 ホームへ	B5 승강장으로 이동	Ascensor a B5 · Andén
1F 接待厅 · 乘电梯或走两侧扶梯至 B1 安检检票	1F Reception · Take the lift or side escalators to security and ticket gates on B1	1F 受付 · エレベーターか両側のエスカレーターでB1の保安検査・改札へ	1F 안내 홀 · 승강기나 양쪽 에스컬레이터로 B1 보안 검색대와 개찰구로 이동하세요	1F Recepción · Baja en ascensor o por las escaleras mecánicas laterales al control y los tornos de B1
乘电梯到1F 接待厅	Lift to 1F · Reception	1F 受付へ	1F 안내 홀로 이동	Ascensor a 1F · Recepción
电梯运行中 · 前往1F 接待厅	Lift in motion · 1F Reception	移動中 · 1F 受付へ	이동 중 · 1F 안내 홀	En movimiento · 1F Recepción
乘电梯到B1 大厅	Lift to B1 · Lobby	B1 ロビーへ	B1 로비로 이동	Ascensor a B1 · Vestíbulo
电梯运行中 · 前往B2 候车厅	Lift in motion · B2 Waiting hall	移動中 · B2 待合室	이동 중 · B2 대합실	En movimiento · B2 Sala de espera
电梯运行中 · 前往B5 站台	Lift in motion · B5 Platform	移動中 · B5 ホームへ	이동 중 · B5 승강장	En movimiento · B5 Andén
电梯运行中 · 前往B1 大厅	Lift in motion · B1 Lobby	移動中 · B1 ロビーへ	이동 중 · B1 로비	En movimiento · B1 Vestíbulo
B1 进出站大厅 · 请从安检门通过	B1 Lobby · Walk through security	B1 ロビー · 検査ゲートを通ってください	B1 로비 · 보안 검색대를 통과하세요	B1 Vestíbulo · Pasa por el control
进站 · 乘直梯或走两侧楼梯到 B1 大厅	Entrance · Take the lift or side stairs to the B1 lobby	入口 · エレベーターか両側の階段でB1ロビーへ	입구 · 승강기나 양쪽 계단으로 B1 로비로 이동하세요	Entrada · Sube al vestíbulo de B1 en ascensor o por las escaleras laterales
B5 站台 · 出站请上 B1 出闸	B5 Platform · Exit via the gates on B1	B5 ホーム · 出口はB1の改札へ	B5 승강장 · B1 개찰구로 나가세요	B5 Andén · Salida por los tornos de B1
B2 候车厅 · 请上 B1 出闸	B2 Waiting hall · Go up to the exit gates on B1	B2 待合室 · 出口はB1の改札へ	B2 대합실 · B1 개찰구로 나가세요	B2 Sala de espera · Salida por B1
B2 候车厅 · 沿两端站台入口下至 B5	B2 Waiting hall · Platforms at both ends, down to B5	B2 待合室 · 両端の入口からB5ホームへ	B2 대합실 · 양쪽 끝에서 B5 승강장으로	B2 Sala de espera · Acceso al andén por ambos extremos
B1 出站 · 沿绿色指引前往出口	B1 · Follow green signs to the exits	B1 · 緑の案内に従い出口へ	B1 · 녹색 표지판을 따라 출구로	B1 · Sigue las señales verdes
B1 出站 · 请先出闸	B1 · Pass through the exit gates	B1 · 出場改札へ	B1 · 개찰구로 나가세요	B1 · Pasa por los tornos de salida
B1 检票口 · 下至 B2 候车厅或 B5 站台	B1 Gates · Down to B2 waiting hall or B5 platforms	B1 改札 · B2 待合室、B5 ホームへ	B1 개찰구 · B2 대합실 또는 B5 승강장으로	B1 Tornos · Baja a la sala de B2 o al andén de B5
乘电梯到地铁站台	Lift to metro platform	エレベーターで地下鉄ホームへ	승강기로 지하철 승강장 이동	Ascensor al andén
乘电梯到值机大厅	Lift to check-in hall	エレベーターで出発ロビーへ	승강기로 탑승 수속장 이동	Ascensor a facturación
请先驶回正线一股道。	Return to main track 1 first.	本線の1番線に戻ってください。	먼저 본선 1번 선로로 돌아가세요.	Vuelve a la vía principal 1.
稳健	Cautious	慎重	신중	Prudente
直达机场	Airport express	空港直行	공항 직행	Directo al aeropuerto
{number} 号站台	Platform {number}	{number} 番ホーム	{number}번 승강장	Andén {number}
双线区间 · {number} 线	Double track · Line {number}	複線区間 · {number} 番線	복선 구간 · {number}번 선로	Vía doble · Línea {number}
云海{number}站	Yunhai {number} Station	雲海{number}駅	윈하이 {number}역	Estación Yunhai {number}
云海{number}	Yunhai {number}	雲海{number}	윈하이 {number}	Yunhai {number}
云海	Yunhai	雲海	윈하이	Yunhai
下一站 机场总站	Next stop Airport terminal	次は空港ターミナル駅	다음 역 공항 터미널	Próxima parada Aeropuerto
请先驶回正线。	Return to the main line first.	先に本線へ戻ってください。	먼저 본선으로 돌아가세요.	Vuelve primero a la vía principal.
机场接轨区外侧股道直通，请选择入口侧站台。	The outer track bypasses this airport junction station. Use the entrance platform.	空港分岐部の外側線は通過専用です。入口側ホームを選んでください。	공항 분기 구간 외측 선로는 통과 전용입니다. 입구 쪽 승강장을 선택하세요.	La vía exterior no para en el enlace del aeropuerto. Usa el andén de entrada.
仅正线	Main line only	本線のみ	본선만	Solo vía principal
高速互通目标间隔 · km	Target interchange spacing · km	高速道路の接続間隔 · km	고속도로 나들목 목표 간격 · km	Intervalo entre enlaces · km
双向高速互通形式	Two-way highway layout	双方向高速の接続形式	양방향 고속도로 분기 형식	Enlace de autopista de doble sentido
四向互通	Four-way interchange	四方向接続	4방향 분기점	Enlace de cuatro vías
三向互通	Three-way interchange	三方向接続	3방향 분기점	Enlace de tres vías
三向与四向交替	Alternate three and four ways	三方向と四方向を交互に配置	3방향과 4방향 교대	Alternar tres y cuatro vías
四向互通匝道数	Ramps per four-way interchange	四方向のランプ数	4방향 분기점 램프 수	Ramales por enlace de cuatro vías
匝道转弯半径 · m	Ramp radius · m	ランプ半径 · m	진출입로 반경 · m	Radio de la rampa · m
条匝道	ramps	本のランプ	개 램프	ramales
雨雪遮挡	Weather shelter	雨雪を遮断	비와 눈 차단	Resguardo de lluvia y nieve
每 {n} km 寻找互通 · 隧道内顺延	Interchanges every {n} km · tunnels skipped	{n} km ごとに接続 · トンネルは除外	{n} km마다 분기점 · 터널 제외	Enlaces cada {n} km · se omiten los túneles
双向高速的三向互通固定 4 条匝道。四向互通先建 4 条右转匝道，选 6 条增加主线左转，选 8 条可全向通行。匝道坡度不超过 6%，立交高度可超出海拔范围。	Three-way junctions have 4 ramps. Four-way junctions start with 4 right turns. Choose 6 for mainline left turns or 8 for all turns. Ramp grades stay below 6%. Decks may exceed the elevation range.	三方向はランプ4本。四方向は右折4本、6本で本線左折、8本で全方向に接続。勾配は6%以下で、高度範囲を超える場合があります。	3방향은 램프 4개입니다. 4방향은 우회전 4개에 6개면 본선 좌회전, 8개면 모든 회전이 가능합니다. 경사는 6% 이하이며 고도 범위를 넘을 수 있습니다.	Tres vías usan 4 ramales. En cuatro vías, 4 permiten giros a la derecha, 6 añaden giros a la izquierda desde la vía principal y 8 permiten todos los giros. Pendiente máxima del 6%. Los tableros pueden exceder la altitud.
高速按设定间隔寻找互通，隧道等不合适的路段会跳过。山路和单向高速使用分支匝道。点击「下一匝道」定位，再次点击可俯瞰双向高速互通。	Highways use the chosen spacing and skip unsuitable sites such as tunnels. Mountain and one-way roads use branches. Select Next ramp to locate it and again for an overhead view on two-way highways.	高速では設定間隔でトンネルなどを避けて接続します。山道と一方通行は支道を使用。「次のランプ」で移動し、双方向高速では再度押すと俯瞰できます。	설정한 간격을 따르며 터널은 건너뜁니다. 산길과 일방통행은 분기를 사용합니다. 다음 램프를 눌러 이동하고 양방향 고속도로에서는 다시 눌러 내려다보세요.	Las autopistas usan el intervalo elegido y omiten túneles y lugares inadecuados. Las vías de montaña y de sentido único usan desvíos. Pulsa Siguiente ramal para localizarlo y de nuevo para verlo desde arriba en autopistas de doble sentido.
预设旅程	Featured journeys	おすすめの旅	추천 여행	Viajes destacados
松林河谷 · 蜿蜒山路	Pine valley · Winding road	松林の谷 · 曲がりくねった山道	솔숲 계곡 · 굽은 산길	Valle de pinos · Carretera sinuosa
火山高地 · 环形火山口	Volcanic uplands · Crater rims	火山高地 · 火口壁	화산 고원 · 분화구 능선	Tierras volcánicas · Bordes de cráteres
沙漠峡谷 · 风蚀河谷	Desert canyon · Windswept valley	砂漠の峡谷 · 風食の谷	사막 협곡 · 바람이 깎은 계곡	Cañón desértico · Valle erosionado por el viento
沙丘旷野 · 沙海高速	Dune fields · Desert highway	砂丘地帯 · 砂漠の高速道路	사구 지대 · 사막 고속도로	Campos de dunas · Autopista del desierto
苔原湖群 · 高速	Tundra lakes · Highway	ツンドラ湖群 · 高速道路	툰드라 호수 · 고속도로	Lagos de la tundra · Autopista
预设使用的种子	Seed for this journey	旅に使うシード	여정에 사용할 시드	Semilla para este viaje
预设原始种子	Original seed	元のシード	기본 시드	Semilla original
使用上方输入的种子	Use the seed entered above	上に入力したシード	위에 입력한 시드 사용	Usar la semilla de arriba
每次随机生成	New random seed each time	毎回ランダム	매번 무작위로 생성	Nueva semilla aleatoria cada vez
复制当前地图链接	Copy current map link	現在のマップのリンクをコピー	현재 지도 링크 복사	Copiar enlace del mapa actual
按实景选地形 · 预设原始种子	Choose by landscape · Original seeds	風景から選ぶ · 元のシード	풍경으로 선택 · 기본 시드	Elige por paisaje · Semillas originales
输入预设代码会载入对应的地形和道路。地图链接还会保留已应用的自定义设置。	Enter a journey code to load its terrain and roads. Map links also preserve applied custom settings.	プリセットコードで地形と道路を読み込みます。マップリンクには適用済みのカスタム設定も含まれます。	프리셋 코드를 입력하면 해당 지형과 도로를 불러옵니다. 지도 링크에는 적용된 사용자 설정도 포함됩니다.	Introduce el código de un viaje para cargar su terreno y carreteras. Los enlaces también conservan los ajustes personalizados aplicados.
地图链接	Map link	マップのリンク	지도 링크	Enlace del mapa
问题定位	Issue location	問題の場所	문제 위치	Ubicación del problema
将圆点对准地形。XYZ 是相机坐标，Terrain XYZ 是地形交点。定位链接会以自由视角打开此处。	Aim at the terrain. XYZ locates the camera and Terrain XYZ its target. The location link opens this free view.	地形に点を合わせます。XYZ はカメラ座標、Terrain XYZ は地形との交点です。位置リンクでこの自由視点を開けます。	지형에 점을 맞추세요. XYZ는 카메라 위치, Terrain XYZ는 지형과의 교점입니다. 위치 링크는 이곳을 자유 시점으로 엽니다.	Apunta al terreno. XYZ indica la posición de la cámara y Terrain XYZ el punto de intersección. El enlace abre aquí la cámara libre.
问题定位信息	Location details	位置情報	위치 정보	Detalles de la ubicación
复制定位和地图链接	Copy location and map link	位置情報とマップのリンクをコピー	위치와 지도 링크 복사	Copiar ubicación y enlace del mapa
已复制到剪贴板。	Copied to clipboard.	クリップボードにコピーしました。	클립보드에 복사했습니다.	Copiado al portapapeles.
已选中文字，请手动复制。	Text selected. Copy it manually.	選択したテキストを手動でコピーしてください。	선택된 텍스트를 직접 복사하세요.	Texto seleccionado. Cópialo manualmente.
请先输入世界种子。	Enter a world seed first.	先にワールドシードを入力してください。	먼저 월드 시드를 입력하세요.	Introduce primero una semilla.
前方未找到合适的露天路段，请继续行驶或调整地形与海拔。	No suitable open stretch found ahead. Keep driving or adjust the terrain and elevation.	この先に適した地上区間が見つかりません。走行を続けるか、地形と標高を調整してください。	앞쪽에 적합한 지상 구간이 없습니다. 계속 주행하거나 지형과 고도를 조정하세요.	No hay un tramo adecuado al aire libre más adelante. Sigue conduciendo o ajusta el terreno y la altitud.
万象山河 · 混合地貌	Wild landscapes · Mixed terrain	山河の旅 · 複合地形	다채로운 산하 · 혼합 지형	Paisajes variados · Terreno mixto
云岭折返 · 盘山公路	Cloud Ridge · Switchbacks	雲の尾根 · つづら折り	구름 능선 · 산악 도로	Cresta de nubes · Curvas de montaña
绿洲公路 · 混合地貌高速	Oasis · Mixed terrain highway	オアシス · 複合地形の高速道路	오아시스 · 혼합 지형 고속도로	Oasis · Autopista de terreno mixto
枫林大道 · 缓坡	Maple Avenue · Gentle grades	紅葉並木 · 緩い坂	단풍 대로 · 완만한 경사	Avenida de los arces · Pendientes suaves
峰林山路 · 喀斯特	Karst Peaks · Mountain road	カルスト峰林 · 山道	카르스트 봉우리 · 산길	Picos kársticos · Carretera de montaña
红岩台地 · 高速	Red Rock Mesa · Highway	赤岩の台地 · 高速道路	붉은 바위 대지 · 고속도로	Meseta roja · Autopista
载入种子与道路设置	Load seed and road settings	シードと道路設定を読み込む	시드 및 도로 설정 불러오기	Cargar semilla y ajustes de carretera
混合地貌	Mixed terrain	複合地形	혼합 지형	Terreno mixto
混合地貌区块大小	Terrain region size	地形のエリアサイズ	지형 구역 크기	Tamaño de las regiones
主路谷地半宽	Main road valley half-width	幹線道路の谷の片幅	간선도로 계곡 반폭	Semiancho del valle de la vía principal
谷地越宽，路旁的缓坡越宽。设为 0 保留原始起伏。无尽海洋、高山雪岭、月球和火星除外。	Wider valleys extend gentle slopes beside the road. Set to 0 for the original relief. Unavailable in ocean, alpine, lunar and Martian terrain.	谷を広げると沿道の緩斜面が広がります。0 で元の起伏を保ちます。海洋・雪山・月・火星は対象外です。	계곡이 넓을수록 길가의 완만한 경사가 넓어집니다. 0은 원래 지형을 유지합니다. 바다, 설산, 달, 화성은 제외됩니다.	Los valles más anchos extienden las pendientes suaves junto a la carretera. Usa 0 para conservar el relieve original. No disponible en océano, alta montaña, la Luna y Marte.
东行主路向北偏移	Northward offset of eastbound road	東行き幹線道路の北へのずれ	동쪽 간선도로의 북쪽 이동 거리	Desplazamiento al norte del tramo hacia el este
地形起伏	Terrain relief	地形の起伏	지형 기복	Relieve del terreno
混合地貌会在同一世界生成森林、草甸、河谷阶地、冰川峡谷等十二种地貌。区块越小，沿途变化越频繁。	Mixed worlds combine twelve landscapes, including forests, meadows, river terraces and glacial valleys. Smaller regions change more often.	複合地形では森林、草原、河岸段丘、氷河谷など12種類の地形が出現します。エリアが小さいほど景色が頻繁に変化します。	숲, 초원, 하안단구, 빙하 계곡 등 열두 가지 지형이 한 세계에 나타납니다. 구역이 작을수록 경치가 자주 바뀝니다.	Los mundos mixtos combinan doce paisajes, como bosques, praderas, terrazas fluviales y valles glaciares. Las regiones pequeñas cambian con más frecuencia.
停车场主路绕机场向东	Turn the garage road east around the airport	駐車場の幹線道路を空港の外から東へ	주차장 간선도로가 공항을 돌아 동쪽으로 향함	Rodear el aeropuerto hacia el este desde el aparcamiento
主路横向摆幅	Main road lateral variation	幹線道路の横方向の振れ幅	간선도로 좌우 변동 폭	Variación lateral de la vía principal
主路弯道变化间距	Main road bend spacing	幹線道路のカーブ間隔	간선도로 굽이 간격	Distancia entre curvas
停车场主路默认向北。铁路从机场转向北方，独立选线。开启东行后仅主路绕机场向东，摆幅和间距影响东行段。	The garage road heads north by default. Trains turn north from the airport on an independent route. Only the road turns east when enabled. Variation and spacing shape that section.	駐車場の幹線道路は標準で北へ進みます。鉄道は空港から北へ曲がり、独自の経路を進みます。東行きを有効にすると道路だけが空港を迂回して東へ進み、振れ幅と間隔がその区間に適用されます。	주차장 간선도로는 기본적으로 북쪽으로 이어집니다. 철도는 공항에서 북쪽으로 돌아 독립된 경로를 따릅니다. 동쪽 회전을 켜면 도로만 공항을 돌아 동쪽으로 향하며 변동 폭과 간격이 해당 구간에 적용됩니다.	La carretera del aparcamiento va al norte por defecto. El tren gira al norte al salir del aeropuerto y sigue su propia ruta. Si activas el giro al este, solo la carretera rodea el aeropuerto. La amplitud y el intervalo se aplican a ese tramo.
高速参考转弯半径（100 km/h）	Reference turning radius at 100 km/h	100 km/h での基準旋回半径	100 km/h 기준 회전 반경	Radio de giro de referencia a 100 km/h
高速转向辅助介入速度	High-speed steering assist onset	高速操舵補助の開始速度	고속 조향 보조 시작 속도	Velocidad de inicio de la asistencia de dirección
数值越小，高速满舵转向越急。介入速度决定半径辅助何时开始平滑过渡。实际半径受车速、抓地力和车型影响。	A smaller radius tightens full-lock turns at speed. Assistance blends in from the selected onset speed. Actual radius depends on speed, grip and vehicle.	半径が小さいほど高速での最大舵角の旋回が鋭くなります。開始速度から徐々に補助が働きます。実際の半径は速度、グリップ、車種で変わります。	반경이 작을수록 고속에서 최대 조향 시 더 급하게 회전합니다. 시작 속도부터 보조가 점진적으로 적용됩니다. 실제 반경은 속도, 접지력, 차량에 따라 달라집니다.	Un radio menor cierra los giros a máxima dirección a alta velocidad. La asistencia entra gradualmente desde la velocidad elegida. El radio real depende de la velocidad, el agarre y el vehículo.
Space 立即制动。达到最低速度、持续按住手刹并给出转向输入后，后轮才逐渐锁止进入漂移。松开手刹、反打方向恢复抓地。稳定辅助按抓地力限制转向，主动漂移时逐渐减弱。雨雪和低抓地力仍会导致自然侧滑。	Space brakes immediately. At or above the minimum speed, hold the handbrake and steer to progressively lock the rear wheels for a drift. Release and countersteer to regain grip. Stability assist limits steering based on grip and fades during a handbrake drift. Low grip, rain and snow can still cause slip.	Space ですぐ制動。最低速度以上で手ブレーキを長押ししながら操舵すると、後輪が徐々にロックしてドリフトします。解除してカウンターを当てるとグリップが戻ります。安定補助はグリップに応じて操舵を抑え、ドリフト中は弱まります。雨や雪、低グリップ路面では横滑りする場合があります。	Space를 누르면 즉시 제동합니다. 최소 속도 이상에서 핸드브레이크를 누른 채 조향하면 뒷바퀴가 점차 잠기며 드리프트합니다. 브레이크를 놓고 반대 방향으로 조향하면 접지력이 회복됩니다. 안정화 보조는 접지력에 맞춰 조향을 제한하며 드리프트 중에는 줄어듭니다. 비나 눈, 낮은 접지력에서도 미끄러질 수 있습니다.	Space frena de inmediato. A partir de la velocidad mínima, mantén el freno de mano y gira para bloquear gradualmente las ruedas traseras e iniciar el derrape. Suelta el freno y contravolantea para recuperar agarre. La asistencia limita la dirección según el agarre y disminuye durante el derrape. La lluvia, la nieve y el bajo agarre aún pueden provocar deslizamientos.
传送到当前世界的机场	Teleport to the airport in this world	現在のワールドの空港へ移動	현재 월드의 공항으로 이동	Ir al aeropuerto de este mundo
传送到当前公路世界的双跑道机场，在机坪选择 13 款飞机并登机。支持自由飞行、反复起降、九种镜头与操纵调校；山路、地形和天气始终共用。	Teleport to the twin-runway airport in the current road world. Choose one of 13 aircraft on the apron and board. Fly freely, take off and land repeatedly, with nine camera views and custom controls. Roads, terrain and weather stay in the same world.	現在の道路ワールドの平行滑走路空港へ移動し、駐機場で13機種から選んで搭乗。自由飛行、繰り返しの離着陸、9視点と操縦調整に対応。道路・地形・天候は同じワールドです。	현재 도로 월드의 평행 활주로 공항으로 이동해 계류장에서 항공기 13종 중 선택해 탑승하세요. 자유 비행, 반복 이착륙, 시점 9개와 조종 설정을 지원하며 도로, 지형, 날씨를 공유합니다.	Viaja al aeropuerto de dos pistas del mundo actual y elige entre 13 aviones en la plataforma. Vuelo libre, despegues y aterrizajes repetidos, nueve cámaras y controles ajustables. Carreteras, terreno y clima comparten el mismo mundo.
当前浏览器无法开启音频，仍可继续探索。	This browser cannot start audio. You can continue exploring.	このブラウザーでは音声を開始できません。探索は続けられます。	이 브라우저에서는 오디오를 시작할 수 없습니다. 탐험은 계속할 수 있습니다.	Este navegador no puede iniciar el audio. Puedes seguir explorando.
声音设置已保留 · 点击页面或按键后开启声音	Sound settings retained · Click the page or press a key to start audio	音声設定を保持しています · 画面をクリックするかキーを押すと音声が始まります	소리 설정이 유지됩니다 · 페이지를 클릭하거나 키를 눌러 소리를 시작하세요	Ajustes de sonido conservados · Haz clic en la página o pulsa una tecla para iniciar el audio
云间空隙	Between cloud banks	雲の切れ間	구름 사이	Entre nubes
NPC 根据前车速度与减速趋势保持车距；越大越提前减速。雨雪抓地力会进一步限制刹车能力。	NPCs follow the lead vehicle's speed and deceleration. Higher values brake earlier; rain and snow further limit braking grip.	NPC は前車の速度と減速傾向に合わせて車間を保ちます。値が大きいほど早めに減速し、雨や雪では制動力も下がります。	NPC는 앞차의 속도와 감속 추세에 맞춰 거리를 유지합니다. 값이 높으면 더 일찍 감속하며 비와 눈은 제동력을 제한합니다.	Los NPC mantienen la distancia según la velocidad y desaceleración del vehículo delantero. Valores altos anticipan el frenado; lluvia y nieve reducen el agarre.
NPC 最大减速度，实际值受轮胎抓地力限制。突然切入且距离不足时仍可能碰撞。	Maximum NPC deceleration, limited by tire grip. Sudden cut-ins with insufficient distance can still cause a crash.	NPC の最大減速度です。実際の制動力はタイヤのグリップに制限され、近距離の割り込みでは衝突する場合があります。	NPC의 최대 감속도이며 타이어 접지력에 따라 제한됩니다. 가까운 거리에서 갑자기 끼어들면 충돌할 수 있습니다.	Desaceleración máxima de los NPC, limitada por el agarre. Incorporaciones bruscas sin distancia suficiente pueden causar choques.
控制变道意愿和冷却速度。NPC 比较相邻车道拥堵与后车接近速度，先打灯再平顺变道；0 禁止主动变道。	Controls lane-change willingness and cooldown. NPCs compare neighboring congestion and approaching rear traffic, signal, then change lanes smoothly. 0 disables voluntary changes.	車線変更の積極性と待機時間を調整します。NPC は隣の混雑と後車の接近速度を確認し、合図して滑らかに移動します。0 で自発的な車線変更を停止します。	차선 변경 빈도와 대기 시간을 조절합니다. NPC는 옆 차로 정체와 뒤차 접근 속도를 확인하고 방향지시등을 켠 뒤 부드럽게 이동합니다. 0이면 자발적 변경을 끕니다.	Controla la frecuencia y espera de los cambios de carril. Los NPC comparan atascos y vehículos que se acercan por detrás, señalizan y cambian suavemente. 0 desactiva cambios voluntarios.
取出冰水并喝水	Take and drink water	冷水を取り出して飲む	찬물 꺼내 마시기	Sacar y beber agua
取水并喝水	Take and drink water	水を取り出して飲む	물 꺼내 마시기	Sacar y beber agua
停车补充冰水	Restock water while parked	停車中に冷水を補充	정차 중 냉수 보충	Reponer agua con el vehículo parado
补充冰水	Restock cold water	冷水を補充	냉수 보충	Reponer agua fría
正在喝水	Drinking water	水を飲んでいます	물을 마시는 중	Bebiendo agua
驻车中	Parked	停車中	정차 중	Estacionado
瓶装水	Bottled water	ボトル入りの水	생수	Agua embotellada
已饮用	Consumed	飲用済み	마신 양	Consumido
停车就座后取用 500 ml 瓶装水；开箱、拿瓶、喝水和收起约 4 秒。下车或换座会结束动作，未喝的水放回箱内。补水需停车，冷藏箱通电可保持低温。	Take a 500 ml bottle while seated and parked. Opening, drinking and putting it away takes about 4 seconds. Leaving or changing seats ends the action and returns untouched water. Restock while parked; power the cooler to keep water cold.	停車して着席中に 500 ml の水を取れます。開閉から飲み終わるまで約 4 秒です。降車や席の変更で中断し、未開封の水は戻します。補充は停車中に行い、冷蔵庫に通電すると低温を保ちます。	착석 및 정차 중 500 ml 물을 꺼냅니다. 꺼내 마시고 정리하는 데 약 4초가 걸립니다. 하차나 좌석 변경 시 중단되고 마시지 않은 물은 반환됩니다. 정차 중 보충하고 냉장고 전원을 켜 차갑게 유지하세요.	Toma una botella de 500 ml sentado y con el vehículo parado. Abrir, beber y guardarla tarda unos 4 segundos. Salir o cambiar de asiento termina la acción y devuelve el agua intacta. Repón agua al aparcar; enciende la nevera para mantenerla fría.
请调高总音量、全部音效及「发动机」音量。	Raise the master, effects and engine volumes.	マスター・効果音・エンジンの音量を上げてください。	전체, 효과음 및 엔진 음량을 높이세요.	Sube el volumen general, de efectos y del motor.
请调高总音量、全部音效及「发动机与换挡机械声」音量。	Raise the master, effects, engine and gearshift volumes.	マスター・効果音・エンジン・変速音の音量を上げてください。	전체, 효과음, 엔진 및 변속 음량을 높이세요.	Sube el volumen general, de efectos, del motor y de los cambios de marcha.
请调高总音量、全部音效及「本车喇叭」音量。	Raise the master, effects and player horn volumes.	マスター・効果音・自車ホーンの音量を上げてください。	전체, 효과음 및 내 차량 경적 음량을 높이세요.	Sube el volumen general, de efectos y de la bocina del vehículo.
音频设备已关闭，请点击强制开启声音重建。	The audio device is closed. Use Force audio recovery to rebuild it.	音声デバイスが閉じられました。「サウンドを強制復旧」で再構築してください。	오디오 장치가 닫혔습니다. 오디오 강제 복구를 눌러 다시 생성하세요.	El dispositivo de audio está cerrado. Usa Forzar recuperación de audio para recrearlo.
音频设备响应超时，请点击强制开启声音重试。	The audio device timed out. Use Force audio recovery to try again.	音声デバイスの応答がタイムアウトしました。「サウンドを強制復旧」で再試行してください。	오디오 장치 응답 시간이 초과되었습니다. 오디오 강제 복구로 다시 시도하세요.	El dispositivo de audio no respondió a tiempo. Usa Forzar recuperación de audio para reintentar.
音频恢复失败，请点击强制开启声音重试。	Audio recovery failed. Use Force audio recovery to try again.	音声の復旧に失敗しました。「サウンドを強制復旧」で再試行してください。	오디오 복구에 실패했습니다. 오디오 강제 복구로 다시 시도하세요.	No se pudo recuperar el audio. Usa Forzar recuperación de audio para reintentar.
3D 世界未启动 · 请重新加载页面	3D world did not start · Reload the page	3D ワールドを開始できませんでした · ページを再読み込みしてください	3D 월드를 시작하지 못했습니다 · 페이지를 새로고침하세요	El mundo 3D no se inició · Recarga la página
本机按键数据无法读取，已使用默认按键。	Saved key bindings could not be read. Default bindings are active.	保存されたキー設定を読み込めません。初期設定を使用しています。	저장된 키 설정을 읽을 수 없어 기본 설정을 사용합니다.	No se pudieron leer las teclas guardadas. Se usan las predeterminadas.
系统组合键保留，请选择其他按键。	This shortcut is reserved by the system. Choose another key.	この組み合わせはシステム用です。別のキーを選んでください。	시스템에서 사용하는 단축키입니다. 다른 키를 선택하세요.	El sistema reserva esta combinación. Elige otra tecla.
按键已生效并保存到当前浏览器。	Key binding applied and saved in this browser.	キー設定を適用し、このブラウザーに保存しました。	키 설정을 적용하고 이 브라우저에 저장했습니다.	Tecla aplicada y guardada en este navegador.
按键已生效，但浏览器不允许本机保存；刷新后会恢复默认。	Key binding applied, but browser storage is blocked. Reloading restores defaults.	キー設定を適用しましたが、ブラウザーが保存を拒否しています。再読み込みすると初期設定に戻ります。	키 설정은 적용되었지만 브라우저가 저장을 차단했습니다. 새로고침하면 기본값으로 돌아갑니다.	Tecla aplicada, pero el navegador bloquea el almacenamiento. Al recargar se restauran los valores predeterminados.
预设文件不能超过 64 KB。	Preset files must not exceed 64 KB.	プリセットファイルは 64 KB 以下にしてください。	프리셋 파일은 64 KB 이하여야 합니다.	El archivo de preajuste no debe superar los 64 KB.
文件不是有效的 JSON。	The file is not valid JSON.	有効な JSON ファイルではありません。	올바른 JSON 파일이 아닙니다.	El archivo no es un JSON válido.
预设格式或参数范围不正确，请使用本版（格式 20）导出的 JSON。当前设置未改变。	Invalid preset format or parameter range. Use JSON exported by this release (format 20). Current settings are unchanged.	プリセット形式または値の範囲が不正です。このバージョンで出力した JSON（形式 20）を使用してください。現在の設定は変更されていません。	프리셋 형식이나 값 범위가 올바르지 않습니다. 이 버전에서 내보낸 JSON(형식 20)을 사용하세요. 현재 설정은 변경되지 않았습니다.	Formato o rango de parámetros no válido. Usa JSON exportado por esta versión (formato 20). Los ajustes actuales no han cambiado.
本机预设数据过大，请先导出或清理。	Saved preset data is too large. Export or remove presets first.	保存されたプリセットが大きすぎます。先に書き出すか削除してください。	저장된 프리셋 데이터가 너무 큽니다. 먼저 내보내거나 삭제하세요.	Los preajustes guardados son demasiado grandes. Expórtalos o elimínalos primero.
本机预设数据不完整，原数据已保留。	Saved preset data is incomplete. The original data has been preserved.	保存されたプリセットが不完全です。元のデータは保持しています。	저장된 프리셋 데이터가 불완전합니다. 원본 데이터는 보존되었습니다.	Los datos de preajustes están incompletos. Se han conservado los originales.
最多保存 32 个预设，请先删除不需要的预设。	Up to 32 presets can be saved. Delete unused presets first.	保存できるプリセットは 32 個までです。不要なものを先に削除してください。	최대 32개의 프리셋을 저장할 수 있습니다. 불필요한 프리셋을 먼저 삭제하세요.	Puedes guardar hasta 32 preajustes. Elimina primero los que no necesites.
道路宽度、高度与密度数值必须在允许范围内。	Road width, height and density must be within the allowed ranges.	道路幅、高さ、密度は許容範囲内に設定してください。	도로 너비, 높이, 밀도는 허용 범위 내에 있어야 합니다.	El ancho, la altura y la densidad deben estar dentro de los rangos permitidos.
请检查道路宽度、车道与高度范围；车道不能过窄，上限不能低于下限。	Check road width, lanes and height ranges. Lanes must be wide enough, and each maximum must be at least its minimum.	道路幅、車線、高さの範囲を確認してください。車線を狭くしすぎず、上限は下限以上に設定してください。	도로 너비, 차로, 높이 범위를 확인하세요. 차로가 너무 좁으면 안 되며 최댓값은 최솟값 이상이어야 합니다.	Revisa el ancho, los carriles y las alturas. Los carriles deben ser suficientemente anchos y cada máximo debe ser igual o mayor que su mínimo.
上限不能低于下限。	The maximum must be at least the minimum.	上限は下限以上に設定してください。	최댓값은 최솟값 이상이어야 합니다.	El máximo debe ser igual o mayor que el mínimo.
沿当前分支寻找可衔接的大桥，可再次点击取消。	Searching this branch for a connected bridge. Click again to cancel.	現在の分岐に接続できる大橋を検索中です。もう一度押すとキャンセルできます。	현재 분기에서 연결 가능한 대교를 찾는 중입니다. 다시 누르면 취소됩니다.	Buscando un puente conectado en este ramal. Pulsa de nuevo para cancelar.
当前范围未找到可衔接桥位，请提高最大坡度或使用自然起伏。	No connected bridge site found within range. Increase the maximum grade or use natural elevation.	範囲内に接続可能な橋の場所が見つかりません。最大勾配を上げるか、自然な起伏を使用してください。	현재 범위에서 연결 가능한 교량 위치를 찾지 못했습니다. 최대 경사를 높이거나 자연 기복을 사용하세요.	No se encontró un puente conectado en el área. Aumenta la pendiente máxima o usa el relieve natural.
当前筛选下没有日志。	No logs match the current filter.	現在のフィルターに一致するログはありません。	현재 필터에 해당하는 로그가 없습니다.	No hay registros que coincidan con el filtro.
启动设置不完整。	Startup settings are incomplete.	起動時の設定が不完全です。	시작 설정이 불완전합니다.	Los ajustes de inicio están incompletos.
预设参数不正确。	Invalid preset parameters.	プリセットの値が不正です。	프리셋 매개변수가 올바르지 않습니다.	Los parámetros del preajuste no son válidos.
操作未完成：	Operation incomplete: 	操作を完了できませんでした：	작업을 완료하지 못했습니다: 	Operación incompleta:
可使用 JSON 导入导出。	You can use JSON import and export.	JSON の読み込み・書き出しを利用できます。	JSON 가져오기와 내보내기를 사용할 수 있습니다.	Puedes importar y exportar JSON.
联机	Multiplayer	マルチプレイ	멀티플레이	Multijugador
出发站	Departure station	出発駅	출발역	Estación de salida
编组与站距	Train and station spacing	編成・駅間距離	열차 편성과 역 간 거리	Composición y distancia
登车驾驶	Board and drive	乗車して運転	탑승하여 운전	Subir y conducir
地铁编组与站距	Metro train and station spacing	地下鉄の編成と駅間距離	지하철 편성과 역 간 거리	Composición del metro y distancia entre estaciones
列车编组	Train formation	列車編成	열차 편성	Composición del tren
单节车厢长度	Car length	車両の長さ	객차 길이	Longitud del vagón
车厢节数	Number of cars	車両数	객차 수	Número de vagones
每节每侧车门组数	Door pairs per side of each car	各車両の片側ドア数	객차 한쪽당 출입문 수	Pares de puertas por lado y vagón
站间距	Station spacing	駅間距離	역 간 거리	Distancia entre estaciones
站距模式	Spacing mode	駅間距離モード	역 간격 모드	Modo de distancia
固定站距	Fixed station spacing	固定の駅間距離	고정 역 간격	Distancia fija entre estaciones
区间随机站距	Random spacing within range	範囲内のランダム駅間距離	범위 내 무작위 역 간격	Distancia aleatoria en un intervalo
交替站距	Alternating station spacing	交互の駅間距離	교대 역 간격	Distancias alternas entre estaciones
最小站距	Minimum spacing	最小駅間距離	최소 역 간격	Distancia mínima
最大站距	Maximum spacing	最大駅間距離	최대 역 간격	Distancia máxima
保留地貌换种子	New seed, same terrain	地形を保ってシード変更	지형 유지 후 시드 변경	Nueva semilla, mismo terreno
站距随机种子	Station spacing seed	駅間距離のシード	역 간격 시드	Semilla de distancias
站距至少 700 m；随机种子相同，车站位置保持一致。	Spacing is at least 700 m. The same seed keeps station positions identical.	駅間距離は 700 m 以上。同じシードでは駅の位置も同じです。	역 간격은 최소 700 m입니다. 같은 시드는 같은 역 위치를 생성합니다.	La distancia mínima es de 700 m. La misma semilla mantiene las posiciones de las estaciones.
站距设置用于正线车站；机场接入段按弯道半径布置。	Spacing settings apply to main-line stations; airport access length follows the curve radius.	駅間距離の設定は本線の駅に適用します。空港接続部の長さは曲線半径に応じて決まります。	역 간격 설정은 본선 역에 적용되며 공항 연결 구간은 곡선 반경에 맞춥니다.	La distancia se aplica a las estaciones de la vía principal; el acceso al aeropuerto se adapta al radio de curva.
最大站距不能小于最小站距。	Maximum spacing cannot be less than minimum spacing.	最大駅間距離は最小駅間距離以上にしてください。	최대 역 간격은 최소 역 간격보다 작을 수 없습니다.	La distancia máxima no puede ser menor que la mínima.
货运整列最多 102 节，包含机车。	Freight consists are limited to 102 vehicles including locomotives.	貨物編成は機関車を含めて最大 102 両です。	화물 편성은 기관차를 포함하여 최대 102량입니다.	Los trenes de carga admiten hasta 102 vehículos incluidas las locomotoras.
每类货物最多 20 节，最多 4 台机车；整列合计最多 102 节，包含机车。	Up to 20 wagons per cargo type and 4 locomotives, with 102 vehicles total including locomotives.	貨物ごとに最大 20 両、機関車は最大 4 両。全体で機関車を含めて最大 102 両です。	화물 종류당 최대 20량, 기관차 최대 4량이며 전체는 기관차를 포함해 최대 102량입니다.	Hasta 20 vagones por tipo de carga y 4 locomotoras; máximo de 102 vehículos en total incluidas las locomotoras.
随机站距	Random station spacing	ランダム駅間距離	무작위 역 간격	Distancia aleatoria
机场总站	Airport terminal	空港ターミナル駅	공항 터미널역	Estación del aeropuerto
机场铁路 · 站距规划与长编组	Airport rail · Station planning and longer trains	空港鉄道 · 駅間距離と長編成	공항 철도 · 역 간격 및 장대 편성	Ferrocarril del aeropuerto · Distancias y trenes largos
铁路默认从机场总站出发，增加换乘大厅、候车细节和导向标识；机场支线以平滑弯道分批汇入正线。	Rail departures now start at the airport terminal, with a transfer hall, waiting areas and wayfinding. Airport tracks join the main line through smooth, staggered curves.	鉄道は空港ターミナル駅から出発。乗換ホール、待合設備、案内を追加し、支線は滑らかな曲線で順次本線へ合流します。	철도는 공항 터미널역에서 출발하며 환승 홀, 대기 시설과 안내 표지를 추가했습니다. 공항 지선은 부드러운 곡선으로 차례로 본선에 합류합니다.	Los trenes salen de la estación del aeropuerto, con vestíbulo de conexión, zonas de espera y señalización. Las vías se incorporan a la principal mediante curvas suaves y escalonadas.
站距支持固定、区间随机和交替模式，范围 700–5000 m；随机种子随配置保存，重访和联机保持一致。	Station spacing supports fixed, ranged-random and alternating modes from 700–5000 m. The saved seed keeps revisits and multiplayer layouts consistent.	駅間距離は固定、範囲内ランダム、交互の各モードで 700–5000 m。保存したシードにより再訪とマルチプレイでも同じ配置になります。	역 간격은 700–5000 m 범위에서 고정, 구간 무작위, 교대 모드를 지원합니다. 저장된 시드로 재방문과 멀티플레이 배치가 일치합니다.	Las distancias admiten modos fijo, aleatorio por intervalo y alterno entre 700 y 5000 m. La semilla guardada mantiene la distribución al volver y en multijugador.
地铁支持 1–25 节，站台适配最长编组。货运保留 10 类货物、每类最多 20 节和最多 4 台机车，整列上限调整为 102 节，包含机车。	Metros support 1–25 cars with matching platforms. Freight keeps 10 cargo types, up to 20 wagons per type and 4 locomotives, with a total cap of 102 vehicles including locomotives.	地下鉄は 1–25 両で、最長編成にホームを対応。貨物は 10 種類、各最大 20 両、機関車最大 4 両を維持し、全体は機関車を含めて最大 102 両です。	지하철은 1–25량이며 승강장도 최장 편성에 맞춥니다. 화물은 10종, 종류당 최대 20량, 기관차 최대 4량을 유지하며 전체는 기관차 포함 최대 102량입니다.	Los metros admiten de 1 a 25 coches y andenes adaptados. La carga mantiene 10 tipos, hasta 20 vagones por tipo y 4 locomotoras, con un máximo total de 102 vehículos incluidas las locomotoras.
车厢、车钩与驾驶室视角沿轨道弧长定位，改善长编组过弯时的间距；短站距自动调整隧道过渡并保留净空。	Cars, couplers and cab cameras follow track arc length to preserve spacing on curves. Short station intervals adapt tunnel transitions while keeping clearance.	車両、連結器、運転室視点を線路の弧長に沿って配置し、曲線の車間を改善。短い駅間距離ではトンネル移行部を調整して空間を確保します。	차량, 연결기와 운전실 시점이 선로의 호 길이를 따라 배치되어 곡선에서 간격을 유지합니다. 짧은 역 간격에서는 터널 전이를 조정하고 여유 공간을 확보합니다.	Los coches, enganches y cámaras siguen la longitud de la vía para mantener la separación en curvas. Las distancias cortas adaptan las transiciones del túnel y conservan el gálibo.
山路口至云海中央	Mountain Road to Yunhai Central	山道口から雲海中央まで	산길 입구에서 윈하이 중앙까지	De Camino de Montaña a Yunhai Central
云海中央至机场西	Yunhai Central to Airport West	雲海中央から空港西まで	윈하이 중앙에서 공항 서쪽까지	De Yunhai Central a Aeropuerto Oeste
恢复默认值	Restore defaults	既定値に戻す	기본값 복원	Restablecer valores
应用配置	Apply configuration	設定を適用	설정 적용	Aplicar configuración
世界联机	Multiplayer world	ワールドマルチプレイ	월드 멀티플레이	Mundo multijugador
用当前世界创建房间	Create a room with this world	現在のワールドでルームを作成	현재 월드로 방 만들기	Crear una sala con este mundo
房间码	Room code	ルームコード	방 코드	Código de sala
加入房间	Join room	ルームに参加	방 참가	Unirse a la sala
地图种子	World seed	ワールドシード	월드 시드	Semilla del mundo
邀请链接	Invite link	招待リンク	초대 링크	Enlace de invitación
复制链接	Copy link	リンクをコピー	링크 복사	Copiar enlace
退出房间	Leave room	ルームから退出	방 나가기	Salir de la sala
关闭联机面板	Close multiplayer panel	マルチプレイパネルを閉じる	멀티플레이 패널 닫기	Cerrar panel multijugador
在线人数	Online players	オンライン人数	온라인 인원	Jugadores conectados
房间玩家	Players in the room	ルーム内のプレイヤー	방 참가자	Jugadores de la sala
云海地铁	Yunhai Metro	雲海メトロ	윈하이 지하철	Metro de Yunhai
山路口站	Mountain Road Station	山道口駅	산길 입구역	Estación Camino de Montaña
云海中央站	Yunhai Central Station	雲海中央駅	윈하이 중앙역	Estación Yunhai Central
机场西站	Airport West Station	空港西駅	공항 서쪽역	Estación Aeropuerto Oeste
山路口	Mountain Road	山道口	산길 입구	Camino de Montaña
云海中央	Yunhai Central	雲海中央	윈하이 중앙	Yunhai Central
机场西	Airport West	空港西	공항 서쪽	Aeropuerto Oeste
站间距随联机房间同步。	Station spacing is shared by the room.	駅間距離はルームで共有されます。	역 간 거리는 방에서 공유됩니다.	La distancia entre estaciones se comparte en la sala.
请检查输入的编组和站间距。	Check the train formation and station spacing.	編成と駅間距離を確認してください。	열차 편성과 역 간 거리를 확인하세요.	Revisa la composición y la distancia entre estaciones.
请回到车站后再调整地铁。	Return to the station to adjust the metro.	地下鉄の設定は駅に戻ってから変更してください。	역으로 돌아온 뒤 지하철을 조정하세요.	Vuelve a la estación para ajustar el metro.
无法应用新的站间距。	Unable to apply the new station spacing.	新しい駅間距離を適用できません。	새 역 간 거리를 적용할 수 없습니다.	No se pudo aplicar la nueva distancia entre estaciones.
本次配置已应用，浏览器当前无法保存。	Settings applied. The browser could not save them.	設定を適用しました。ブラウザーに保存できませんでした。	설정을 적용했습니다. 브라우저에 저장하지 못했습니다.	Configuración aplicada. El navegador no pudo guardarla.
整列	Train length	編成全長	열차 길이	Longitud del tren
每侧共	Per side	片側合計	한쪽당	Por lado
组车门	door pairs	組のドア	쌍의 출입문	pares de puertas
站间共	Total station spacing	駅間距離の合計	역 간 거리 합계	Distancia total entre estaciones
节 ·	cars ·	両 ·	량 ·	vagones ·
每节每侧	Per side per car	各車両の片側	객차 한쪽당	Por lado y vagón
组门	door pairs	組のドア	쌍의 출입문	pares de puertas
地铁驾驶	Metro driving	地下鉄の運転	지하철 운전	Conducción del metro
线路位置	Position on the line	路線上の位置	노선 내 위치	Posición en la línea
地铁站序	Metro stops	地下鉄の停車駅	지하철 정차역	Paradas del metro
行车仪表	Train instruments	運転計器	운전 계기	Instrumentos del tren
列车操纵	Train controls	列車の操作	열차 조작	Controles del tren
客室	Passenger cabin	客室	객실	Cabina de pasajeros
回中 · C	Center view · C	視点を戻す · C	시점 중앙 · C	Centrar vista · C
线路限速	Line speed limit	路線制限速度	노선 제한 속도	Límite de la línea
允许速度	Permitted speed	許容速度	허용 속도	Velocidad permitida
加速度	Acceleration	加速度	가속도	Aceleración
坡度	Gradient	勾配	경사	Pendiente
全常用制动估算	Estimated full-service stop	常用最大ブレーキの停止距離（目安）	최대 상용 제동 시 예상 정지 거리	Parada estimada con freno de servicio máximo
牵引输出	Tractive effort	牽引力	견인력	Esfuerzo de tracción
制动输出	Braking effort	制動力	제동력	Esfuerzo de frenado
牵引	Traction	牽引	견인	Tracción
滑行	Coasting	惰行	타행	Marcha por inercia
减挡 · S	Lower notch · S	ノッチを下げる · S	단계 내리기 · S	Bajar punto · S
归零 · X	Coast · X	惰行 · X	타행 · X	Marcha libre · X
加挡 · W	Raise notch · W	ノッチを上げる · W	단계 올리기 · W	Subir punto · W
开门 · D	Open doors · D	ドアを開ける · D	문 열기 · D	Abrir puertas · D
关门 · D	Close doors · D	ドアを閉める · D	문 닫기 · D	Cerrar puertas · D
换向 · R	Reverse direction · R	進行方向を切り替える · R	진행 방향 전환 · R	Invertir marcha · R
紧急制动	Emergency brake	非常ブレーキ	비상 제동	Freno de emergencia
返回最近站	Return to nearest station	最寄り駅に戻る	가장 가까운 역으로 돌아가기	Volver a la estación más cercana
下一站	Next stop	次の停車駅	다음 정차역	Próxima parada
已停靠	At the platform	停車中	정차 완료	En el andén
线路终点	End of track	線路終端	선로 끝	Fin de vía
机场方向	Toward airport	空港方面	공항 방면	Hacia el aeropuerto
沿线方向	Along the main line	本線方面	본선 방면	Por la línea principal
山路方向	Toward Mountain Road	山道方面	산길 방면	Hacia Camino de Montaña
限速制动	Speed protection brake	速度制限制動	제한 속도 제동	Frenado por límite de velocidad
再生＋摩擦	Regenerative + friction	回生＋摩擦	회생＋마찰	Regenerativo + fricción
再生制动	Regenerative brake	回生ブレーキ	회생 제동	Freno regenerativo
车门已打开 · 牵引锁定	Doors open · Traction locked	ドア開 · 牽引ロック	문 열림 · 견인 잠금	Puertas abiertas · Tracción bloqueada
车门正在打开	Doors opening	ドア開動作中	문 열리는 중	Abriendo puertas
车门正在关闭	Doors closing	ドア閉動作中	문 닫히는 중	Cerrando puertas
列车已暂停	Train paused	列車を一時停止しました	열차 일시 정지	Tren en pausa
紧急制动已锁定	Emergency brake engaged	非常ブレーキ作動中	비상 제동 작동 중	Freno de emergencia activado
速度防护正在制动	Speed protection is braking	速度保護が制動中です	속도 보호 제동 중	Protección de velocidad frenando
站台停车 · D 开门	At platform · D opens doors	駅停車中 · D でドア開	승강장 정차 · D로 문 열기	En el andén · D abre las puertas
滑行中	Coasting	惰行中	타행 중	En marcha por inercia
停在站台停车标记 ±4 米内才能开门。	Stop within 4 m of the platform marker to open the doors.	ドアを開けるには停車位置標の前後4 m以内に停車してください。	출입문을 열려면 정차 표지판에서 4 m 이내에 정차하세요.	Detente a menos de 4 m de la marca del andén para abrir las puertas.
停车、关门并将牵引手柄归零后才能换向。	Stop, close the doors and set the controller to neutral to reverse.	停車し、ドアを閉めてハンドルを中立にすると進行方向を切り替えられます。	정차하고 문을 닫은 뒤 제어기를 중립에 놓으면 방향을 바꿀 수 있습니다.	Detente, cierra las puertas y pon el mando en neutro para invertir la marcha.
房间资料无效，请核对房间码或地图设置。	Invalid room data. Check the room code and world settings.	ルーム情報が無効です。ルームコードやワールド設定を確認してください。	방 정보가 잘못되었습니다. 방 코드나 월드 설정을 확인하세요.	Datos de sala no válidos. Comprueba el código y los ajustes del mundo.
房间不存在或已关闭，请向对方索取新的房间码。	Room unavailable. Ask for a new room code.	ルームがありません。新しいルームコードを確認してください。	방을 찾을 수 없습니다. 새 방 코드를 요청하세요.	Sala no disponible. Pide un código nuevo.
房间已满，可请房主新建一个房间。	The room is full. Ask the host to create a new room.	満員です。ホストに新しいルームの作成を頼んでください。	방이 가득 찼습니다. 호스트에게 새 방을 요청하세요.	La sala está llena. Pide al anfitrión que cree otra.
联机服务器已满，请稍后再试。	The multiplayer server is full. Try again later.	マルチプレイサーバーが満員です。しばらくしてからお試しください。	멀티플레이 서버가 가득 찼습니다. 나중에 다시 시도하세요.	El servidor multijugador está lleno. Inténtalo más tarde.
请输入 8 位房间码。	Enter an eight-character room code.	8文字のルームコードを入力してください。	8자리 방 코드를 입력하세요.	Introduce un código de sala de ocho caracteres.
已退出房间。	You left the room.	ルームから退出しました。	방에서 나왔습니다.	Has salido de la sala.
邀请链接已复制。	Invite link copied.	招待リンクをコピーしました。	초대 링크가 복사되었습니다.	Enlace de invitación copiado.
邀请链接已选中，可以手动复制。	The invite link is selected. Copy it manually.	招待リンクを選択しました。手動でコピーできます。	초대 링크가 선택되었습니다. 직접 복사할 수 있습니다.	El enlace está seleccionado. Cópialo manualmente.
无法连接联机服务器，请确认打开的是提供房间服务的地址。	Cannot connect. Open a server address that supports multiplayer rooms.	接続できません。ルーム対応サーバーのアドレスを開いてください。	접속할 수 없습니다. 방 기능을 제공하는 서버 주소를 열어 주세요.	No se puede conectar. Abre una dirección de servidor compatible con salas multijugador.
正在连接房间…	Connecting to room…	ルームに接続中…	방에 연결 중…	Conectando con la sala…
无法加载房间地图，请重试。	Could not load the room world. Try again.	ルームのワールドを読み込めません。再試行してください。	방의 월드를 불러올 수 없습니다. 다시 시도하세요.	No se pudo cargar el mundo de la sala. Inténtalo de nuevo.
房间连接已断开，可使用原房间码重新加入。	Disconnected. Rejoin with the same room code.	接続が切れました。同じルームコードで再参加できます。	연결이 끊겼습니다. 같은 방 코드로 다시 참가할 수 있습니다.	Conexión perdida. Vuelve con el mismo código de sala.
联机房间使用固定地图，退出房间后可以更换地图。	The room uses a shared map. Leave the room to change the map.	ルームのマップは固定です。マップ変更はルーム退出後にできます。	방 지도는 고정됩니다. 방에서 나간 뒤 지도를 바꿀 수 있습니다.	La sala usa un mapa compartido. Sal de la sala para cambiarlo.
徒步探索	Exploring on foot	徒歩で探索	도보 탐험	Explorando a pie
驾车	Driving	運転中	운전 중	Conduciendo
玩家	Player	プレイヤー	플레이어	Jugador
（你）	 (you)	（あなた）	(나)	 (tú)
准备中	Getting ready	準備中	준비 중	Preparándose
返回车站	Return to station	駅に戻る	역으로 돌아가기	Volver a la estación
返回	Back	戻る	뒤로	Volver
驾驶室 · V	Cab · V	運転室 · V	운전실 · V	Cabina · V
跟随视角 · V	Follow · V	追従視点 · V	추적 시점 · V	Seguir · V
暂停 · P	Pause · P	一時停止 · P	일시 정지 · P	Pausa · P
继续 · P	Resume · P	再開 · P	계속 · P	Reanudar · P
2010 · 云海现代型	2010 · Yunhai Modern	2010 · 雲海現代形	2010 · 윈하이 현대형	2010 · Yunhai moderno
1990 · 复古红白型	1990 · Vintage Red & Cream	1990 · レトロ赤白形	1990 · 복고형 레드·크림	1990 · Clásico rojo y crema
2028 · 海湾流线型	2028 · Coastal Streamliner	2028 · 湾岸流線形	2028 · 해안 유선형	2028 · Costero aerodinámico
2035 · 曙光快线型	2035 · Daybreak Express	2035 · 曙エクスプレス	2035 · 새벽 급행형	2035 · Expreso Amanecer
珠白铜线 · 宽弧形风挡 · 分段式翼形灯组	Pearl white with copper trim · Wide curved windshield · Split wing-shaped lights	パールホワイトと銅色の帯 · 幅広い曲面窓 · 分割型の翼形ライト	펄 화이트와 구리색 띠 · 넓은 곡면 창 · 분할형 날개 조명	Blanco perla con franja cobriza · Parabrisas curvo ancho · Faros divididos en forma de ala
暮紫银顶 · 低矮长车鼻 · 双段贯穿灯	Violet body and silver roof · Low, elongated nose · Two-piece light bar	紫の車体と銀の屋根 · 低く長い先頭部 · 二分割のライトバー	보라색 차체와 은색 지붕 · 길고 낮은 전두부 · 분할형 라이트 바	Carrocería violeta y techo plateado · Morro bajo y alargado · Barra luminosa de dos piezas
2030 · 超流线型	2030 · Hyperstream	2030 · 超流線形	2030 · 초유선형	2030 · Ultraaerodinámico
地铁模型来源与许可	Metro model source and license	地下鉄モデルの出典とライセンス	지하철 모델 출처 및 라이선스	Origen y licencia del modelo de metro
正在载入车模…	Loading train model…	車両モデルを読み込み中…	열차 모델 불러오는 중…	Cargando el modelo del tren…
简化车模	Basic train model	簡易車両モデル	간단한 열차 모델	Modelo básico del tren
车型	Model	車種	차종	Modelo
铁路出发	Rail departure	鉄道の出発	철도 출발	Salida ferroviaria
旅程导航	Journey navigation	旅のナビゲーション	여정 탐색	Navegación del viaje
选择列车与出发位置，开始铁路旅程。	Choose a train and departure point to begin your rail journey.	列車と出発場所を選び、鉄道の旅を始めましょう。	열차와 출발 위치를 선택하고 철도 여행을 시작하세요.	Elige un tren y un punto de salida para comenzar tu viaje ferroviario.
云海铁路 · 出发与界面焕新	Cloud Rail · Refined journeys and interface	雲海鉄道 · 出発と画面を刷新	운해 철도 · 출발 및 인터페이스 개선	Ferrocarril Yunhai · Viajes e interfaz renovados
三代地铁 · 独立调速与驾驶指引	Three metro generations · Speed tuning and driving guidance	三世代の地下鉄 · 個別速度設定と運転案内	3세대 지하철 · 개별 속도 설정 및 운전 안내	Tres generaciones de metro · Ajuste de velocidad y guía de conducción
1990 复古、2010 现代和 2030 超流线地铁，默认车型上限分别为 110、126、160 km/h，牵引与阻力随车型变化。	The 1990 vintage, 2010 modern and 2030 hyperstream metros default to 110, 126 and 160 km/h, with distinct traction and drag.	1990 レトロ、2010 現代、2030 超流線形の既定上限は 110、126、160 km/h。牽引力と抵抗も車種別です。	1990 복고형, 2010 현대형, 2030 초유선형 지하철의 기본 상한은 110, 126, 160 km/h이며 견인과 저항도 다릅니다.	Los metros clásico de 1990, moderno de 2010 y ultraaerodinámico de 2030 tienen límites de 110, 126 y 160 km/h, con tracción y resistencia propias.
行车与外观支持独立保存各车型速度上限，可选择线路保护、车型速度、自定义上限或无电子限速。	Operation and appearance saves speed caps per model, with line protection, model caps, custom caps or no electronic cap.	運転と外観で車種別の速度上限を保存し、路線保護、車種上限、任意上限、電子制限なしを選べます。	운전과 외관에서 차종별 속도 상한을 저장하고 노선 보호, 차종 상한, 사용자 상한, 전자 제한 없음을 선택합니다.	Operación y aspecto guarda límites por modelo y permite protección de vía, límites por modelo, personalizados o sin límite electrónico.
现代型采用圆润短车头，超流线型重做收束长车鼻、曲面风挡、贯穿灯带和车顶整流罩；复古型增加铆接细节和机械速度表。	The modern metro has a rounded short nose; the hyperstream has a tapered long nose, curved windscreen, continuous lights and roof fairings. The vintage adds rivets and a mechanical speedometer.	現代形は丸い短い先頭部、超流線形は長い先頭部、曲面窓、一体型ライト、屋根カバーを採用。レトロ形はリベットと機械式速度計を追加。	현대형은 둥근 짧은 전두부, 초유선형은 긴 전두부와 곡면창, 일체형 조명, 지붕 페어링을 사용합니다. 복고형은 리벳과 기계식 속도계를 추가했습니다.	El modelo moderno tiene frente corto redondeado; el ultraaerodinámico incorpora morro largo, parabrisas curvo, luces continuas y carenados. El clásico añade remaches y velocímetro mecánico.
铁路出发新增驾驶指引，操纵台按状态提示发车、关门和制动步骤；货运增加制动管路、软管、手轮和防滑踏板。	Rail departures include driving guidance and the console shows departure, door and brake steps for the current state. Freight adds brake pipes, hoses, handwheels and grip steps.	鉄道出発に運転案内を追加。操作台は状態に応じて発車、ドア、制動手順を表示。貨物は配管、ホース、手輪、踏板を追加。	철도 출발에 운전 안내를 추가하고 운전대가 상태에 따라 출발, 문, 제동 단계를 안내합니다. 화물에는 제동 배관, 호스, 수동 핸들, 미끄럼 방지 발판을 추가했습니다.	Las salidas ferroviarias incluyen guía de conducción y pasos de salida, puertas y frenado según el estado. La carga añade tuberías, mangueras, volantes y estribos antideslizantes.
铁路模型与站台细化：增加客室行李架、吊环、扶手和隔断，货运轮轴随列车运动；车站增加座椅、盲道、墙板和灯带。	Refined trains and platforms: passenger luggage racks, straps, armrests and partitions; moving freight wheelsets; station seating, tactile paving, wall panels and lighting.	列車とホームを精密化。荷物棚、つり革、ひじ掛け、仕切り、動く貨車の車輪、駅の座席、点字ブロック、壁面、照明を追加しました。	열차와 승강장을 세밀하게 개선했습니다. 짐 선반, 손잡이, 팔걸이, 칸막이, 화물차 윤축 애니메이션과 역의 좌석, 점자 블록, 벽 패널, 조명을 추가했습니다.	Trenes y andenes más detallados: portaequipajes, asideros, reposabrazos y mamparas; ruedas de carga animadas; asientos, pavimento táctil, paneles e iluminación en estaciones.
车外视角支持拖动 360° 环绕、滚轮缩放与 C 回中，驾驶室和客室也能自由转头。	Drag exterior views to orbit 360°, scroll to zoom and press C to center. Look freely around the cab and passenger cabin.	車外はドラッグで360°回転、ホイールでズーム、Cで中央に戻せます。運転室と客室でも自由に見回せます。	외부 시점은 드래그로 360° 회전하고 휠로 확대하며 C로 중앙에 복귀합니다. 운전실과 객실에서도 자유롭게 둘러볼 수 있습니다.	Arrastra las vistas exteriores para girar 360°, usa la rueda para acercarte y C para centrar. Mira libremente dentro de la cabina y el coche de pasajeros.
顶部导航在窄屏横向滚动，机场和铁路出发面板分组显示选项，主要出发操作固定在面板底部；短屏也可滚动访问全部内容。	Navigation scrolls horizontally on narrow screens. Airport and rail departure panels group their options and keep departure actions at the bottom; short screens can scroll through all content.	狭い画面では上部ナビを横スクロールできます。空港と鉄道の出発パネルは項目を整理し、出発操作を下部に固定。低い画面でもスクロールで全項目を操作できます。	좁은 화면에서 상단 탐색을 가로로 스크롤할 수 있습니다. 공항과 철도 출발 패널은 옵션을 그룹화하고 주요 출발 버튼을 하단에 고정하며, 낮은 화면에서도 전체 내용을 스크롤할 수 있습니다.	La navegación se desplaza horizontalmente en pantallas estrechas. Los paneles de salida agrupan opciones y mantienen las acciones abajo; las pantallas bajas permiten recorrer todo el contenido.
修复短屏顶部导航遮挡登机按钮、地下车站坡道缺失、弯道轨道接缝和驾驶台速度表量程不一致的问题。	Fixed navigation covering boarding buttons on short screens, missing underground station ramps, gaps on curved tracks and inconsistent cab speedometer scales.	低い画面でナビが搭乗ボタンを覆う問題、地下駅のスロープ欠落、曲線レールの隙間、運転台速度計の目盛り不一致を修正しました。	낮은 화면에서 탐색 막대가 탑승 버튼을 가리는 문제, 지하역 경사로 누락, 곡선 선로 틈새 및 운전실 속도계 눈금 불일치를 수정했습니다.	Se corrigieron los botones de embarque tapados por la navegación, las rampas ausentes en estaciones subterráneas, los huecos en vías curvas y las escalas incoherentes del velocímetro.
云海国际机场铁路总站	Yunhai International Airport Rail Terminal	雲海国際空港鉄道ターミナル	윈하이 국제공항 철도 터미널	Terminal ferroviaria del Aeropuerto Internacional de Yunhai
机场铁路总站	Airport rail terminal	空港鉄道ターミナル	공항 철도 터미널	Terminal ferroviaria del aeropuerto
机场站台	Airport platform	空港駅のホーム	공항 승강장	Andén del aeropuerto
货运机车	Freight locomotive	貨物機関車	화물 기관차	Locomotora de mercancías
平行线间距	Track spacing	軌道中心間隔	선로 중심 간격	Separación entre vías
道床宽度	Track bed width	道床幅	도상 폭	Ancho de la plataforma de vía
线路供电	Track electrification	線路の電化方式	선로 급전 방식	Electrificación de la vía
架空接触网	Overhead wires	架線	가공 전차선	Catenaria
地面第三轨	Third rail	第三軌条	제3궤조	Tercer carril
无供电	No electrification	非電化	비전철	Sin electrificación
牵引机车数量	Locomotive count	機関車数	기관차 수	Número de locomotoras
台机车	locomotives	両の機関車	대의 기관차	locomotoras
混合编组	Mixed consist	混合編成	혼합 편성	Composición mixta
各类货车节数	Wagon count by cargo	貨物別貨車数	화물별 화차 수	Vagones por carga
行车与外观	Operation and appearance	運転と外観	운전과 외관	Operación y aspecto
按车型速度驾驶	Use model speed caps	車種別の上限で運転	차종별 속도 상한 적용	Usar límites por modelo
各车型速度上限	Speed cap by model	車種別の最高速度	차종별 최고 속도	Velocidad máxima por modelo
等待车门关闭，联锁解除后按 W 发车。	Wait for the doors to close and the interlock to release, then press W to depart.	ドアが閉まり、インターロックが解除されたら W で発車。	문이 닫히고 인터록이 해제되면 W로 출발하세요.	Espera a que se cierren las puertas y se libere el enclavamiento, luego pulsa W para salir.
按住 S 制动，停车后按 R 换向。	Hold S to brake, then press R to reverse when stopped.	S 長押しで制動、停止後 R で方向転換。	S를 눌러 제동하고 정차 후 R로 방향을 바꾸세요.	Mantén S para frenar y pulsa R al detenerte para invertir el sentido.
如何驾驶列车	How to drive a train	列車の運転方法	열차 운전 방법	Cómo conducir un tren
登车后关门，确认动力接通、制动已缓解。	After boarding, close the doors, turn on power and release the brakes.	乗車後はドアを閉め、動力とブレーキの緩解を確認します。	탑승 후 문을 닫고 동력을 켜고 제동을 해제하세요.	Al subir, cierra las puertas, conecta la potencia y libera los frenos.
全真模式按 W / S 调整挡位，X 滑行；货运按 B / N 施闸与缓解。	In simulation, W / S change notches and X coasts; freight uses B / N to apply and release brakes.	全真モードは W / S でノッチ、X で惰行。貨物は B / N で制動と緩解。	시뮬레이션에서 W / S로 단계를 바꾸고 X로 타행합니다. 화물은 B / N으로 제동과 해제를 합니다.	En simulación, W / S cambia puntos y X deja rodar; en carga, B / N aplica y libera frenos.
Q 切换简易模式，按住 W 加速、S 制动；Space 紧急制动，A 自动驾驶。	Q switches to simple mode: hold W to accelerate and S to brake; Space is emergency braking and A enables autopilot.	Q で簡易モード。W 長押しで加速、S で制動。Space は非常制動、A は自動運転。	Q로 간편 모드 전환: W를 누르면 가속, S는 제동입니다. Space는 비상 제동, A는 자동 운전입니다.	Q activa el modo sencillo: mantén W para acelerar y S para frenar; Space es el freno de emergencia y A activa el piloto automático.
车型上限与无限速可在「行车与外观」中调整。	Model caps and uncapped driving are in Operation and appearance.	車種別の上限と速度制限なしは「運転と外観」で設定できます。	차종별 상한과 무제한 주행은 운전과 외관에서 조절합니다.	Los límites por modelo y la conducción sin límite se ajustan en Operación y aspecto.
货运速度上限	Freight speed cap	貨物列車の速度上限	화물 열차 속도 상한	Velocidad máxima de mercancías
允许弯道超速脱轨	Allow derailment on curves at excessive speed	曲線での速度超過による脱線を許可	곡선 구간 과속 탈선 허용	Permitir descarrilamientos por exceso de velocidad en curvas
关闭弯道超速脱轨	Disable curve derailments	カーブでの脱線を無効にする	곡선 구간 과속 탈선 끄기	Desactivar descarrilamientos en curvas
脱轨默认关闭。车型与货运速度可独立设置，填 0 取消该项上限。无电子限速适用于手动和自动驾驶，终端缓冲保护仍然生效。	Derailments are off by default. Set passenger and freight caps independently and enter 0 to clear a cap. Uncapped mode applies to manual and automatic driving with buffer-stop protection.	脱線は既定で無効です。車種と貨物列車の速度上限は個別に設定でき、0 で解除できます。電子速度制限なしは手動と自動運転に適用され、車止めの保護は有効です。	탈선은 기본적으로 꺼져 있습니다. 차종과 화물의 속도 상한을 개별로 설정하고 0을 입력하면 해제됩니다. 전자 제한 없음은 수동과 자동 운전에 적용되며 종단 보호는 유지됩니다.	Los descarrilamientos están desactivados de forma predeterminada. Ajusta por separado los límites de pasajeros y mercancías, con 0 para quitarlos. El modo sin límite se aplica a la conducción manual y automática y mantiene la protección de fin de vía.
圆润短车头 · 不锈钢车身 · 电子驾驶台	Rounded short nose · Stainless body · Electronic cab	丸みのある短い先頭部 · ステンレス車体 · 電子運転台	둥근 짧은 전두부 · 스테인리스 차체 · 전자 운전대	Frente corto redondeado · Acero inoxidable · Cabina electrónica
经典方头 · 铆接车身 · 机械仪表	Classic square nose · Riveted body · Mechanical gauges	角形の先頭部 · リベット車体 · 機械式計器	고전 사각 전두부 · 리벳 차체 · 기계식 계기	Frente clásico cuadrado · Carrocería remachada · Instrumentos mecánicos
收束长车鼻 · 全景曲面风挡 · 贯穿灯带	Tapered long nose · Panoramic curved windscreen · Full-width lights	絞り込んだ長い先頭部 · 曲面パノラマ窓 · 一体型ライト	긴 유선형 전두부 · 파노라마 곡면 전면창 · 일체형 조명	Morro largo afilado · Parabrisas panorámico curvo · Luces continuas
机场通勤 · 大件行李架	Airport commuter · Large luggage racks	空港通勤 · 大型荷物棚	공항 통근 · 대형 수하물 선반	Servicio de aeropuerto · Portaequipajes grandes
观景侧窗 · 山地通勤	Scenic side windows · Mountain commuter	展望側窓 · 山岳通勤	전망 측면창 · 산악 통근	Ventanas panorámicas · Servicio de montaña
点击列车复位返回轨道。	Select Reset train to return to the track.	列車をリセットして線路に戻ります。	열차 재설정을 눌러 선로로 복귀하세요.	Pulsa Reiniciar tren para volver a la vía.
按 P 继续驾驶。	Press P to resume driving.	P で運転を再開。	P를 눌러 운전을 계속하세요.	Pulsa P para reanudar la marcha.
停车后按 Space 解除紧急制动。	Stop, then press Space to release the emergency brake.	停止後、Space で非常制動を解除。	정차 후 Space로 비상 제동을 해제하세요.	Detente y pulsa Space para liberar el freno de emergencia.
返回车站，选择有供电线路或内燃机车。	Return to the station and choose an electrified line or a diesel locomotive.	駅に戻り、電化路線またはディーゼル機関車を選択。	역으로 돌아가 전철화 노선이나 디젤 기관차를 선택하세요.	Vuelve a la estación y elige una vía electrificada o una locomotora diésel.
停车后按 E 接通动力。	Stop, then press E to turn on power.	停止後、E で動力を投入。	정차 후 E로 동력을 켜세요.	Detente y pulsa E para conectar la potencia.
按 D 关门，等待车门联锁解除。	Press D to close the doors and wait for the interlock to release.	D でドアを閉め、インターロック解除を待ちます。	D로 문을 닫고 인터록 해제를 기다리세요.	Pulsa D para cerrar las puertas y espera a que se libere el enclavamiento.
按 N 缓解空气制动，等待风压恢复。	Press N to release the air brake and wait for pressure to recover.	N で空気ブレーキを緩解し、圧力の回復を待ちます。	N으로 공기 제동을 해제하고 압력 회복을 기다리세요.	Pulsa N para liberar el freno neumático y espera a que se recupere la presión.
自动按站运行；操作牵引或制动可接管。	Automatic station service; use traction or braking to take over.	駅ごとの自動運転中。牽引または制動で手動に切り替え。	역별 자동 운행 중입니다. 가속 또는 제동으로 수동 전환하세요.	Servicio automático por estaciones; usa tracción o freno para tomar el control.
按住 W 发车，松开滑行；按住 S 制动。	Hold W to depart, release to coast; hold S to brake.	W 長押しで発車、離すと惰行。S 長押しで制動。	W를 눌러 출발하고 놓으면 타행합니다. S를 눌러 제동하세요.	Mantén W para salir, suelta para rodar; mantén S para frenar.
按 W 逐级加挡发车，按 X 滑行。	Press W to raise traction notches and depart; X coasts.	W でノッチを上げて発車、X で惰行。	W로 단계를 올려 출발하고 X로 타행하세요.	Pulsa W para subir la tracción y salir; X deja rodar.
按 X 收牵引，B 逐级施闸，N 缓解。	X cuts traction, B applies brake stages, N releases.	X で牽引を切り、B で段階制動、N で緩解。	X로 견인을 끊고 B로 단계 제동, N으로 해제하세요.	X corta la tracción, B aumenta el freno y N lo libera.
按住 S 制动，停车后按 D 开门。	Hold S to brake, then press D to open doors when stopped.	S 長押しで制動、停止後 D でドアを開きます。	S를 눌러 제동하고 정차 후 D로 문을 여세요.	Mantén S para frenar y pulsa D al detenerte para abrir las puertas.
按 S 减挡至制动区，停车后按 D 开门。	Press S down into braking notches, then D to open doors when stopped.	S で制動ノッチまで下げ、停止後 D でドアを開きます。	S로 제동 단계까지 내리고 정차 후 D로 문을 여세요.	Pulsa S hasta los puntos de freno y D al detenerte para abrir las puertas.
遵守线路限速	Enforce line speed limits	路線制限速度に従う	노선 제한 속도 준수	Aplicar los límites de la vía
无电子限速	No electronic speed cap	電子速度制限なし	전자 속도 제한 없음	Sin límite electrónico
恢复原设置	Restore settings	設定を戻す	설정 복원	Restaurar ajustes
最低牵引目标	Minimum traction target	力行時の最低目標速度	견인 최저 목표 속도	Velocidad mínima en tracción
牵引加速度	Traction acceleration	力行加速度	견인 가속도	Aceleración de tracción
常用减速度	Service deceleration	常用減速度	상용 감속도	Deceleración de servicio
加减速度填 0 使用车型默认值。最低牵引目标仅在加挡时生效，受当前限速约束。	Set acceleration or deceleration to 0 for model defaults. The minimum target applies under power and respects the speed cap.	加減速度は 0 で車種の既定値になります。最低目標は力行時のみ有効で、制限速度を守ります。	가감속도 0은 차량 기본값입니다. 최저 목표는 견인 중에만 적용되며 제한 속도를 넘지 않습니다.	Usa 0 para la aceleración o deceleración del modelo. El objetivo mínimo solo se aplica en tracción y respeta el límite de velocidad.
车门已关闭 · 联锁确认中	Doors closed · Checking interlock	ドア閉 · 鎖錠確認中	문 닫힘 · 잠금 확인 중	Puertas cerradas · Verificando bloqueo
自定义上限	Custom cap	任意の上限	사용자 지정 상한	Límite personalizado
自定义涂装	Custom livery	塗装をカスタマイズ	사용자 지정 도장	Pintura personalizada
列车颜色	Train color	列車色	열차 색상	Color del tren
线路无供电 · 可选内燃货运机车	The line has no power · Choose a diesel locomotive	非電化路線 · ディーゼル貨物機関車を選択	비전철 노선 · 디젤 기관차 선택	Vía sin alimentación · Elige una locomotora diésel
弯道超速脱轨 · 列车可复位	Derailed on a curve · Reset train	曲線で速度超過により脱線 · 列車をリセット	곡선 과속으로 탈선 · 열차 재설정	Descarrilamiento en curva · Reinicia el tren
列车复位	Reset train	列車をリセット	열차 재설정	Reiniciar tren
列车已复位。	Train reset.	列車をリセットしました。	열차가 재설정되었습니다.	Se ha reiniciado el tren.
铁路声音	Rail sound	鉄道の音	철도 소리	Sonido ferroviario
行车音乐 · M	Journey music · M	走行音楽 · M	주행 음악 · M	Música de viaje · M
鸣笛 · H	Horn · H	警笛 · H	경적 · H	Bocina · H
罐液	Liquid cargo	液体貨物	액체 화물	Carga líquida
木材	Timber	木材	목재	Madera
谷物	Grain	穀物	곡물	Grano
煤炭	Coal	石炭	석탄	Carbón
钢卷	Steel coils	鋼材コイル	강철 코일	Bobinas de acero
机械设备	Machinery	機械設備	기계 장비	Maquinaria
冷藏货物	Refrigerated goods	冷蔵貨物	냉장 화물	Mercancías refrigeradas
站号	Station number	駅番号	역 번호	Número de estación
目的站号	Station no.	目的駅番号	목적지 번호	N.º de estación
选站与调速	Trip controls	駅と速度	역 및 속도	Destino y velocidad
目的站	Destination	目的駅	목적지	Destino
直达	Direct	直行	직행	Directo
折返	Reverse	折り返し	회차	Inversión
取消直达 · A	Cancel direct · A	直行を解除 · A	직행 취소 · A	Cancelar directo · A
自动驾驶 · 直达	Autopilot · Direct	自動運転 · 直行	자동 운전 · 직행	Conducción automática · Directo
到站停车，按 A 取消直达。	Stops at the destination. Press A to cancel.	目的駅で停車します。A で直行を解除。	목적지에 정차합니다. A로 직행을 취소하세요.	Se detendrá en destino. Pulsa A para cancelar.
请输入有效站号。	Enter a valid station number.	有効な駅番号を入力してください。	올바른 역 번호를 입력하세요.	Introduce un número de estación válido.
直通线没有站台。	Through tracks have no platforms.	通過線にはホームがありません。	통과선에는 승강장이 없습니다.	Las vías de paso no tienen andenes.
已在目的站。	Already at the destination.	すでに目的駅にいます。	이미 목적지에 있습니다.	Ya estás en el destino.
制动距离不足，请选择更远的车站。	Not enough braking distance. Select a farther station.	制動距離が足りません。より遠い駅を選んでください。	제동 거리가 부족합니다. 더 먼 역을 선택하세요.	No hay distancia para frenar. Elige una estación más lejana.
本趟限速	Trip cap	今回の上限	이번 운행 제한	Límite de viaje
调速	Set cap	設定	설정	Ajustar
驾驶时输入目的站号并点击直达。列车会越过中间站，到站停车。按 A 可取消直达。本趟限速填 0 可解除电子限速，留空调速可恢复原设置。	Enter a station number and select Direct to skip intermediate stops and halt at the destination. Press A to cancel. Set the trip cap to 0 for no electronic limit or apply a blank value to restore your settings.	駅番号を入力し直行を選ぶと、途中駅を通過して目的駅で停車します。A で解除。今回の上限は 0 で電子制限を解除し、空欄で設定すると元の設定に戻ります。	역 번호를 입력하고 직행을 누르면 중간 역을 지나 목적지에 정차합니다. A로 취소합니다. 이번 운행 제한을 0으로 설정하면 전자 제한을 해제하고 빈칸을 적용하면 원래 설정으로 돌아갑니다.	Introduce el número y pulsa Directo para omitir paradas intermedias y detenerte en destino. Pulsa A para cancelar. Usa 0 para quitar el límite electrónico o aplica un valor en blanco para restaurar los ajustes.
站台弯曲强度	Platform curvature	ホームの曲がり具合	승강장 곡률	Curvatura del andén
起伏比例 100% 跟随公路，0% 保持基准高度。手动修改上下坡会关闭坡度同步。混合线路的架桥落差越小，越容易跨谷架桥。	100% follows road elevation and 0% keeps the base level. Editing a grade disables synchronization. A lower drop threshold creates more bridges on mixed lines.	100%で道路の起伏に合わせ、0%で基準高度を保ちます。勾配の手動変更で同期を解除します。混合路線では最小落差を下げると橋が増えます。	100%는 도로 기복을 따르고 0%는 기준 높이를 유지합니다. 경사를 직접 조정하면 동기화가 꺼집니다. 혼합 노선에서는 최소 낙차가 작을수록 다리가 늘어납니다.	El 100% sigue la carretera y el 0% mantiene la altura base. Editar las pendientes desactiva la sincronización. Un umbral menor crea más puentes en líneas mixtas.
跟随公路坡度 · 最高 6%	Follow road grade · max 6%	道路勾配に追従 · 最大6%	도로 경사 따르기 · 최대 6%	Seguir pendiente vial · máx. 6%
公路起伏跟随比例	Road elevation variation	道路の起伏への追従率	도로 기복 반영 비율	Intensidad del relieve de la carretera
自动架桥起始落差	Minimum drop for automatic bridges	自動架橋の最小落差	자동 교량 최소 낙차	Desnivel mínimo para puentes automáticos
桥头过渡基准长度	Base bridge approach length	橋の取付部の基準長	교량 진입부 기준 길이	Longitud base de transición al puente
铁路间距变化幅度	Rail separation variation	線路の離隔の変動幅	철도 간격 변동 폭	Variación de la separación ferroviaria
允许铁路在站间跨越或下穿主路	Allow rail crossings above or below the main road	駅間で幹線道路との立体交差を許可	역 사이에서 주도로와 입체 교차	Permitir cruces a distinto nivel con la carretera
高架铁路可上跨主路，混合线路和地面线路可下穿主路。选择跟随公路海拔、交替转弯，并将弯道横移和间距变化设为正值。线路会避开净空不足的路段。	Viaducts can cross above the road. Mixed and surface lines can cross below it. Use road-relative elevation, alternating curves and positive bend and spacing variation. Routes require safe clearance.	高架線は道路の上、混合線と地上線は道路の下を通ります。道路追従と交互カーブを選び、横移動と間隔変化を正の値にします。高さに余裕のない区間は避けます。	고가선은 도로 위로, 혼합선과 지상선은 도로 아래로 교차합니다. 도로 고도 추종과 교대 곡선을 선택하고 곡선 이동 및 간격 변화에 양수를 입력하세요. 여유 공간이 필요합니다.	El viaducto pasa por encima de la carretera y las líneas mixtas o de superficie por debajo. Usa la altura de la carretera, curvas alternas y variaciones positivas. Se exige un gálibo seguro.
中间站台	Inner platform	中間ホーム	중앙 승강장	Andén central
4 条停靠线 + 2 条直通线	4 stopping tracks + 2 through tracks	停車線4線 + 通過線2線	정차선 4개 + 통과선 2개	4 vías de parada + 2 de paso
6 条停靠线 + 2 条直通线	6 stopping tracks + 2 through tracks	停車線6線 + 通過線2線	정차선 6개 + 통과선 2개	6 vías de parada + 2 de paso
8 条停靠线 + 2 条直通线	8 stopping tracks + 2 through tracks	停車線8線 + 通過線2線	정차선 8개 + 통과선 2개	8 vías de parada + 2 de paso
车站设 4、6 或 8 条停靠线，中央两条直通线贯穿全站。出站后逐级并回双线。站台较长或转弯半径较大时，系统会延长过短的站距。	Choose 4, 6 or 8 platform tracks around two through tracks. They merge back into two tracks outside the station. Long platforms or wide turns may require longer station spacing.	停車線は4・6・8線、中央の通過線は2線です。駅を出ると順に複線に合流します。長いホームや大きな曲線半径には駅間を延長します。	승강장 선로 4개, 6개 또는 8개와 중앙 통과선 2개를 배치합니다. 역을 지나면 차례로 복선에 합류합니다. 긴 승강장이나 큰 곡선 반경에 맞춰 역 간격이 늘어날 수 있습니다.	Elige 4, 6 u 8 vías con andén y dos centrales de paso. Al salir se unen de forma escalonada en dos vías. Los andenes largos y las curvas amplias pueden requerir más distancia entre estaciones.
地面站和高架站的站台会沿轨道转弯。将弯曲强度设为 0 可取消站台额外弯曲。选择区间随机站距后，同一个种子能重现相同的车站位置。	Surface and elevated platforms follow the track. Set curvature to 0 to remove extra platform bends. Random spacing reproduces the same stations for the same seed.	地上駅と高架駅のホームは線路に沿います。曲がり具合を 0 にすると追加の曲線はなくなります。ランダム駅間距離は同じシードで再現できます。	지상역과 고가역 승강장은 선로를 따릅니다. 곡률을 0으로 설정하면 추가 곡선이 사라집니다. 무작위 역 간격은 같은 시드로 재현됩니다.	Los andenes de superficie y elevados siguen la vía. Usa 0 para quitar la curvatura adicional. Con separación aleatoria, la misma semilla reproduce las posiciones de las estaciones.
取消定位	Cancel search	検索を取り消す	검색 취소	Cancelar búsqueda
前往车站	Go to station	駅へ移動	역으로 이동	Ir a la estación
奇数站至偶数站	Odd to even station	奇数駅から偶数駅	홀수 역에서 짝수 역	De estación impar a par
偶数站至下一站	Even to next station	偶数駅から次の駅	짝수 역에서 다음 역	De estación par a la siguiente
站内股道总数	Total station tracks	駅構内の線路数	역 구내 총 선로 수	Total de vías en la estación
道岔所需最小站距	Minimum spacing for turnouts	分岐に必要な最小駅間距離	분기기에 필요한 최소 역 간격	Distancia mínima para los desvíos
1975 · 银城钢厢型	1975 · Silver City	1975 · 銀城鋼製車	1975 · 은성 강철차	1975 · Ciudad de Plata
2002 · 青岚通勤型	2002 · Jade Commuter	2002 · 青嵐通勤形	2002 · 청람 통근형	2002 · Cercanías Jade
2024 · 晴川观光型	2024 · River Vista	2024 · 晴川展望形	2024 · 청천 관광형	2024 · Vista del Río
2040 · 星弧磁悬浮	2040 · Star Arc Maglev	2040 · 星弧リニア	2040 · 별빛 자기부상열차	2040 · Maglev Arco Estelar
波纹钢板 · 双圆灯 · 贯通暖光车厢	Fluted steel · Round lamps · Warm walk-through saloons	波形鋼板 · 丸形灯 · 暖色照明の貫通客室	골판 강철 · 원형등 · 따뜻한 조명의 연결 객실	Acero acanalado · Faros redondos · Pasillos con luz cálida
墨绿短头 · 分体风挡 · 米色客室	Green short cab · Split windscreen · Cream interior	深緑の短い先頭部 · 分割前窓 · ベージュの客室	짙은 녹색 단두형 · 분할 전면창 · 베이지 객실	Frente corto verde · Parabrisas dividido · Interior crema
珊瑚红腰线 · 低窗台 · 全景侧窗	Coral stripe · Low sills · Panoramic windows	コーラルの帯 · 低い窓台 · 大型展望窓	산호색 띠 · 낮은 창턱 · 파노라마 창	Franja coral · Alféizares bajos · Ventanas panorámicas
悬浮底盘 · 弧形灯翼 · 无轮导向模组	Levitating chassis · Curved lights · Wheelless guides	浮上式車体 · 曲線ライト · 車輪のない案内装置	부상 차체 · 곡선 조명 · 무바퀴 가이드	Chasis flotante · Luces curvas · Guías sin ruedas
雪原重载电力	Tundra Heavy Electric	雪原重電機	설원 중량 전기 기관차	Eléctrica pesada Tundra
赤峡重载内燃	Canyon Heavy Diesel	赤峡重ディーゼル機	적협 중량 디젤 기관차	Diésel pesada Cañón
货车样式	Wagon style	貨車の形式	화차 형식	Estilo de vagón
标准车厢	Standard wagons	標準車	표준 화차	Vagones estándar
加强车厢	Reinforced wagons	強化車	보강 화차	Vagones reforzados
两款交替	Alternate both	交互に連結	교대로 연결	Alternar ambos
列车数量上限	Train limit	列車数の上限	최대 열차 수	Límite de trenes
行车密度	Train density	運行密度	열차 밀도	Densidad de trenes
对向车型	Oncoming model	対向車種	반대편 차종	Modelo opuesto
跟随玩家	Match player	プレイヤーと同じ	플레이어와 동일	Igual al jugador
客货混跑	Mixed fleet	旅客・貨物混在	여객·화물 혼합	Flota mixta
对向涂装	Oncoming livery	対向車の塗装	반대편 도색	Pintura opuesta
轮换涂装	Rotate liveries	塗装を順に変更	도색 순환	Alternar pinturas
整车涂装	Train livery	列車の塗装	열차 도색	Pintura del tren
原厂涂装	Factory livery	標準塗装	기본 도색	Pintura de fábrica
晨雾蓝	Misty blue	朝霧ブルー	안개빛 파랑	Azul bruma
朱红奶油	Vermilion and cream	朱色とクリーム	주홍과 크림	Bermellón y crema
松林金	Pine and gold	松葉と金	솔잎과 금색	Pino y oro
极光紫	Aurora violet	オーロラ紫	오로라 보라	Violeta aurora
熔岩橙	Lava orange	溶岩オレンジ	용암 주황	Naranja lava
樱花粉	Cherry blossom	桜色	벚꽃 분홍	Rosa cerezo
港湾黄	Harbor yellow	港湾イエロー	항구 노랑	Amarillo puerto
冰川银	Glacier silver	氷河シルバー	빙하 은색	Plata glaciar
列车模型精度	Train model detail	列車モデルの精度	열차 모델 정밀도	Detalle de los trenes
高模	High detail	高精細	고정밀	Alto
低模	Low detail	軽量	저사양	Bajo
高模显示精细客室和走行部，远处对向客车使用简模。低模保留驾驶、车门和编组，减少模型加载。	High detail adds interiors and running gear. Distant oncoming passenger trains use simpler models. Low detail reduces loading while keeping driving, doors and formations.	高精細では客室と走行装置を詳しく表示します。遠くの対向旅客列車は簡略化されます。軽量でも運転、ドア、編成は維持されます。	고정밀은 객실과 주행 장치를 자세히 표시합니다. 먼 여객열차는 단순화됩니다. 저사양도 운전, 출입문과 편성을 유지합니다.	El detalle alto añade interiores y rodaje. Los trenes de pasajeros lejanos se simplifican. El detalle bajo reduce la carga y conserva conducción, puertas y composición.
客车沿用你的节数、车长和车门布局，货运沿用机车数与配货。密度越高，发车间距越短。单线仅在能容纳整列车的会车线停靠，无供电时使用内燃机车。	Passenger trains use your car count, length and doors. Freight uses your engines and cargo mix. Higher density shortens gaps. Single-track sidings must fit the entire train. Unpowered lines use diesels.	旅客車は両数、車長、ドア配置、貨物車は機関車数と積荷を引き継ぎます。高密度ほど間隔が短くなります。単線は編成が収まる待避線のみ使用し、非電化区間はディーゼル車を使います。	여객은 차량 수, 길이, 문 배치를 따르고 화물은 기관차 수와 적재 구성을 따릅니다. 밀도가 높으면 간격이 짧아집니다. 단선은 열차 전체가 들어가는 대피선만 사용하고 비전철 구간은 디젤로 운행합니다.	Los trenes usan tu número de coches, longitud y puertas o tus locomotoras y carga. Más densidad reduce la separación. En vía única se usan apartaderos donde quepa todo el tren. Sin alimentación se usa diésel.
对向 NPC 列车	Oncoming NPC train	対向 NPC 列車	반대편 NPC 열차	Tren NPC en sentido contrario
对向列车	Oncoming train	対向列車	반대편 열차	Tren en sentido contrario
自动驾驶 · A	Automatic operation · A	自動運転 · A	자동 운전 · A	Conducción automática · A
自动驾驶 · 待机	Autopilot · Standby	自動運転 · 待機	자동 운전 · 대기	Piloto automático · En espera
自动驾驶 · 站台停靠	Automatic operation · Station stop	自動運転 · 停車中	자동 운전 · 정차	Conducción automática · Parada
自动驾驶 · 按站运行	Automatic operation · Station service	自動運転 · 駅間走行	자동 운전 · 역간 운행	Conducción automática · En servicio
请先恢复动力并解除紧急制动。	Restore power and release the emergency brake first.	動力を入れて非常ブレーキを解除してください。	동력을 켜고 비상 제동을 해제하세요.	Restablece la tracción y libera el freno de emergencia.
A 自动驾驶 · Q 切换模式 · R 换向 · Space 紧急制动	A automatic operation · Q mode · R reverse · Space emergency brake	A 自動運転 · Q モード切替 · R 方向切替 · Space 非常ブレーキ	A 자동 운전 · Q 모드 전환 · R 방향 전환 · Space 비상 제동	A automático · Q modo · R invertir marcha · Espacio freno de emergencia
移动鼠标观察 · IJKL 平移 · U/O 升降 · Esc 释放	Move mouse to look · IJKL move · U/O height · Esc release	マウスで見回す · IJKL で移動 · U/O で昇降 · Esc で解除	마우스로 둘러보기 · IJKL 이동 · U/O 높이 조절 · Esc 해제	Mueve el ratón para mirar · IJKL desplazar · U/O altura · Esc liberar
拖动观察 · IJKL 平移 · U/O 升降 · 双击锁定	Drag to look · IJKL move · U/O height · Double-click to lock	ドラッグで見回す · IJKL で移動 · U/O で昇降 · ダブルクリックで固定	드래그해 둘러보기 · IJKL 이동 · U/O 높이 조절 · 더블클릭 잠금	Arrastra para mirar · IJKL desplazar · U/O altura · Doble clic para bloquear
拖动 360° 环绕 · 滚轮缩放 · C 回中	Drag to orbit 360° · Scroll to zoom · C center	ドラッグで360°回転 · ホイールでズーム · Cで中央	드래그로 360° 회전 · 휠로 확대/축소 · C 중앙	Arrastra para girar 360° · Rueda para zoom · C centrar
拖动 360° 观察 · 双击锁定 · C 回中	Drag to look 360° · Double-click to lock · C center	ドラッグで360°見回す · ダブルクリックで固定 · Cで中央	드래그로 360° 둘러보기 · 더블클릭 잠금 · C 중앙	Arrastra para mirar 360° · Doble clic para bloquear · C centrar
移动鼠标 360° 观察 · Esc 释放 · C 回中	Move mouse to look 360° · Esc release · C center	マウスで360°見回す · Escで解除 · Cで中央	마우스로 360° 둘러보기 · Esc 해제 · C 중앙	Mueve el ratón para mirar 360° · Esc liberar · C centrar
出发位置	Departure location	出発位置	출발 위치	Punto de salida
车站	Station	駅	역	Estación
云海车辆段	Yunhai Depot	雲海車両基地	윈하이 차량기지	Depósito de Yunhai
直接上正线	Main line	本線から出発	본선에서 출발	Vía principal
列车类型	Train type	列車の種類	열차 종류	Tipo de tren
客运地铁	Passenger metro	旅客地下鉄	여객 지하철	Metro de pasajeros
货运列车	Freight train	貨物列車	화물 열차	Tren de mercancías
轨道生成	Track generation	線路生成	선로 생성	Generación de vías
铁路与地铁	Rail and metro	鉄道と地下鉄	철도와 지하철	Ferrocarril y metro
调整铁路生成、站台、列车编组与涂装。	Adjust rail generation, platforms, train formations and liveries.	線路生成、ホーム、列車編成と塗装を調整します。	선로 생성, 승강장, 열차 편성과 도색을 조정합니다.	Ajusta las vías, los andenes, las composiciones y la pintura.
铁路配置在应用后保存	Rail settings are saved when applied	適用すると鉄道設定が保存されます	적용하면 철도 설정이 저장됩니다	Los ajustes ferroviarios se guardan al aplicarlos
套用铁路走向	Apply rail alignment preset	線形プリセットを適用	선형 사전 설정 적용	Aplicar un trazado ferroviario predefinido
手动设置	Manual settings	手動設定	수동 설정	Ajustes manuales
站间直线	Straight between stations	駅間を直線で結ぶ	역 사이 직선	Recta entre estaciones
舒缓铁路	Gentle rail alignment	緩やかな線形	완만한 선형	Trazado ferroviario suave
蜿蜒铁路	Winding rail alignment	曲線の多い線形	굴곡진 선형	Trazado ferroviario sinuoso
山地铁路	Mountain rail alignment	山岳鉄道の線形	산악 철도 선형	Trazado ferroviario de montaña
沿线城市密度	City density along the line	沿線の市街地密度	철도 연선의 도시 밀도	Densidad urbana a lo largo de la vía
沿线街区类型	District type along the line	沿線の街区タイプ	철도 연선 지구 유형	Tipo de barrio junto a la vía
按种子混合	Seeded mix	シードによる組み合わせ	시드에 따른 혼합	Mezcla según la semilla
住宅区	Residential district	住宅街	주거 지구	Barrio residencial
商务区	Business district	商業地区	업무 지구	Distrito comercial
工业区	Industrial district	工業地区	산업 지구	Distrito industrial
站间上下坡上限可在 1–40% 内分别设置。机场、车场和站台附近使用缓坡，优先保留净空与接轨距离。	Set uphill and downhill limits independently from 1–40%. Airport, depot and platform approaches use gentler grades to preserve clearance and track connections.	駅間の上りと下りの勾配上限を 1–40% で個別に設定できます。空港、車両基地、ホーム付近では、空間と線路接続の距離を確保するため緩い勾配を使います。	역 사이의 오르막과 내리막 한도를 1–40%에서 각각 설정할 수 있습니다. 공항, 차량기지와 승강장 주변은 여유 공간과 접속 거리를 위해 경사가 완만합니다.	Ajusta por separado las pendientes de subida y bajada entre 1 y 40%. Los accesos del aeropuerto, el depósito y los andenes emplean pendientes más suaves para conservar el gálibo y las conexiones.
自定义车身主色	Custom body color	車体のメインカラーを変更	차체 기본색 변경	Personalizar el color de la carrocería
车身主色	Body color	車体のメインカラー	차체 기본색	Color de la carrocería
自定义饰带颜色	Custom stripe color	帯色を変更	띠 색상 변경	Personalizar el color de la franja
饰带颜色	Stripe color	帯色	띠 색상	Color de la franja
自定义车顶颜色	Custom roof color	屋根の色を変更	지붕 색상 변경	Personalizar el color del techo
车顶颜色	Roof color	屋根の色	지붕 색상	Color del techo
车身饰带样式	Body stripe style	車体の帯パターン	차체 띠 모양	Estilo de franja de la carrocería
单饰带	Single stripe	単帯	한 줄 띠	Una franja
双饰带	Double stripe	二重帯	두 줄 띠	Dos franjas
无饰带	No stripe	帯なし	띠 없음	Sin franja
线路与车站布置	Line and station layout	路線と駅の配置	노선 및 역 배치	Trazado de la línea y las estaciones
地上地下混合 · 遇山穿隧，跨谷架桥	Mixed line · Mountain tunnels and valley bridges	地上・地下混在 · 山岳トンネルと谷の高架橋	지상·지하 혼합 · 산악 터널과 계곡 교량	Línea mixta · Túneles de montaña y viaductos
地面站	Surface stations	地上駅	지상역	Estaciones en superficie
六层车站 · 1F 出租车 / B1 检票 / B2 候车 / B3–B4 停车 / B5 站台	Six levels · 1F taxis / B1 gates / B2 waiting / B3–B4 parking / B5 platforms	6フロア · 1F タクシー / B1 改札 / B2 待合室 / B3–B4 駐車場 / B5 ホーム	6개 층 · 1F 택시 / B1 개찰 / B2 대합실 / B3–B4 주차 / B5 승강장	Seis niveles · 1F taxis / B1 tornos / B2 espera / B3–B4 aparcamiento / B5 andenes
地下站	Underground stations	地下駅	지하역	Estaciones subterráneas
高架站	Elevated stations	高架駅	고가역	Estaciones elevadas
站台目标长度	Target platform length	ホームの目標長	승강장 목표 길이	Longitud objetivo del andén
水平站台	Level platform	水平ホーム	수평 승강장	Andén horizontal
目标长度填 0，站台按整列车长生成。填入更大的值可以加长站台，最长 650 米。检修库始终按整列车长生成。站台保持水平，坡道从站外开始。	Set 0 to match the train length, or enter a longer platform length up to 650 m. Maintenance bays always match the train. Grades start beyond the level platform.	0 で編成と同じ長さに設定します。より長いホームも 650 m まで指定できます。検修庫は編成と同じ長さです。ホームは水平で、勾配は駅の外から始まります。	0을 입력하면 승강장이 열차 길이에 맞춰집니다. 최대 650 m까지 연장할 수 있습니다. 정비고는 항상 열차 길이에 맞춰집니다. 승강장은 수평이며 경사는 역 밖에서 시작됩니다.	Usa 0 para igualar la longitud del tren o elige un andén más largo de hasta 650 m. La nave de mantenimiento mide lo mismo que el tren. Las pendientes empiezan fuera del andén horizontal.
正线最小曲线半径	Minimum main-line curve radius	本線の最小曲線半径	본선 최소 곡선 반경	Radio mínimo de curva en vía principal
正线弯道横移	Main-line curve offset	本線曲線の横方向変位	본선 곡선 횡오프셋	Desplazamiento lateral de la curva
站间弯道数	Curves between stations	駅間の曲線数	역 사이 곡선 수	Curvas entre estaciones
站间弯道方向	Curve direction between stations	駅間の曲線方向	역 사이 곡선 방향	Dirección de las curvas entre estaciones
交替转弯	Alternate directions	左右交互	방향 교대	Direcciones alternas
向远离公路一侧弯曲	Curve away from the road	道路と反対側へ曲がる	도로 반대 방향으로 굽기	Curvas alejándose de la carretera
向公路一侧弯曲	Curve toward the road	道路側へ曲がる	도로 쪽으로 굽기	Curvas hacia la carretera
弯道占用可用站间比例	Share of available distance used for curves	使用可能な駅間距離に占める曲線の割合	가용 역 간 거리 중 곡선 비율	Porcentaje de la distancia disponible destinado a curvas
最大上坡坡度	Maximum uphill grade	上りの最大勾配	최대 오르막 경사	Pendiente máxima de subida
最大下坡坡度	Maximum downhill grade	下りの最大勾配	최대 내리막 경사	Pendiente máxima de bajada
铁路海拔模式	Rail altitude mode	鉄道の標高モード	철도 고도 모드	Modo de altitud ferroviaria
跟随公路海拔 · 站间微调	Follow road elevation · adjust between stations	道路の標高に追従 · 駅間で調整	도로 고도 추종 · 역간 조정	Seguir altitud de carretera · ajuste entre estaciones
站间独立海拔目标	Independent targets between stations	駅間の個別標高目標	역 사이 독립 고도 목표	Objetivos independientes entre estaciones
站间抬升高度	Rise between stations	駅間の上昇量	역 사이 상승 높이	Elevación entre estaciones
站间下沉高度	Dip between stations	駅間の下降量	역 사이 하강 높이	Descenso entre estaciones
铁路海拔下目标	Low rail altitude target	鉄道の低い標高目標	철도 최저 고도 목표	Objetivo bajo de altitud ferroviaria
铁路海拔上目标	High rail altitude target	鉄道の高い標高目標	철도 최고 고도 목표	Objetivo alto de altitud ferroviaria
隧道长度	Tunnel length	トンネルの長さ	터널 길이	Longitud del túnel
候车层以下目标深度	Target depth below waiting hall	待合階からの目標深度	대합실 아래 목표 깊이	Profundidad bajo la sala de espera
正线限速	Main-line speed limit	本線制限速度	본선 제한 속도	Límite de la vía principal
隧道限速	Tunnel speed limit	トンネル制限速度	터널 제한 속도	Límite del túnel
机场支线限速	Airport branch speed limit	空港支線の制限速度	공항 지선 제한 속도	Límite del ramal al aeropuerto
车辆段限速	Depot speed limit	車両基地の制限速度	차량기지 제한 속도	Límite del depósito
道岔侧线限速	Siding speed limit	側線の制限速度	측선 제한 속도	Límite de la vía de apartado
站间侧线生成间隔	Siding interval (station gaps)	側線の設置間隔（駅間）	측선 배치 간격(역간)	Intervalo de vías de apartado (tramos)
侧线距正线	Siding offset from main track	本線から側線までの距離	본선에서 측선까지의 거리	Separación entre vía principal y de apartado
侧线间隔按站间区段计数，填 0 可关闭。净空或最小半径不足时跳过该区段。	The interval counts gaps between stations. Set it to 0 to disable sidings. Gaps with insufficient clearance or curve radius are skipped.	側線の間隔は駅間の数で指定し、0 で無効になります。建築限界や最小曲線半径を確保できない区間には設置されません。	측선 간격은 역간 구간 수로 지정하며 0으로 끌 수 있습니다. 여유 공간이나 최소 곡선 반경이 부족하면 해당 구간을 건너뜁니다.	El intervalo se mide en tramos entre estaciones. Usa 0 para desactivar las vías de apartado. Se omiten los tramos sin gálibo o radio de curva suficiente.
每隔几站设大站	Stations per major station	大規模駅の設置間隔	대형역 배치 간격	Intervalo entre estaciones principales
生成铁路立交	Generate rail flyovers	鉄道立体交差を生成	철도 입체 교차 생성	Generar cruces ferroviarios a distinto nivel
铁路默认跟随公路海拔。独立模式在机场接轨段后逐步升降，坡度、桥梁和隧道净空优先。限速填 0 取消上限，大站间隔填 0 关闭。	Rail follows road elevation by default. Independent profiles start after the airport connection and respect grades and structure clearances. Enter 0 to remove a speed cap or disable major stations.	標準では道路の標高に追従します。独立モードは空港接続後に勾配と建築限界を守って昇降します。0 で速度制限や主要駅を無効にできます。	기본적으로 도로 고도를 따릅니다. 독립 모드는 공항 연결 후 경사와 구조물 여유 높이를 반영합니다. 0은 속도 제한이나 거점역을 끕니다.	El tren sigue la altitud de la carretera por defecto. Los perfiles independientes comienzan tras el enlace del aeropuerto y respetan pendientes y gálibos. Usa 0 para quitar el límite o desactivar estaciones principales.
车场与正线间距	Depot offset from main line	車両基地と本線の間隔	차량기지와 본선 간격	Separación entre depósito y vía principal
车场间隔	Depot interval	車両基地の設置間隔	차량기지 배치 간격	Intervalo entre depósitos
铁路与主路横向间距	Rail offset from main road	幹線道路からの線路の距離	간선 도로와 철도의 간격	Distancia entre el tren y la carretera principal
铁路出机场后沿停车场主路向北延伸，过弯时自动调整间距。偏移填 0 自动留出净空。开启主路东行时，铁路仍向北。	From the airport the railway follows the garage main road north, adjusting separation on bends. Set the offset to 0 for automatic clearance. The railway still heads north if the road turns east.	空港を出ると駐車場の幹線道路に沿って北上し、カーブで間隔を調整します。0 で自動設定します。道路が東に曲がっても線路は北上します。	공항에서 주차장 간선 도로를 따라 북쪽으로 가며 곡선에서 간격을 조절합니다. 0이면 자동으로 간격을 확보합니다. 도로가 동쪽으로 가도 철도는 북쪽으로 갑니다.	Desde el aeropuerto el tren sigue la vía principal del aparcamiento hacia el norte y ajusta la distancia en las curvas. Usa 0 para el ajuste automático. Si la vía gira al este, el tren sigue hacia el norte.
站	stations	駅	역	estaciones
机场接轨后每隔 5–20 站设置一座通过式车场。站间空间不足时，车场所在区段自动加长。驾驶时按 G 选择前方车场。	Beyond the airport junction, a through depot is placed every 5–20 stations. Its section is extended when more space is needed. Press G while driving to select the next depot.	空港の合流点を過ぎると5～20駅ごとに通り抜けできる車両基地が設置されます。空間が不足する場合は駅間が延長されます。運転中に G を押すと次の車両基地を選択できます。	공항 합류점 이후 5~20개 역마다 통과형 차량기지가 배치됩니다. 공간이 부족하면 차량기지가 위치한 구간이 연장됩니다. 운전 중 G를 눌러 다음 차량기지를 선택하세요.	Tras el enlace con el aeropuerto se instala un depósito de paso cada 5–20 estaciones. El tramo se amplía si hace falta espacio. Pulsa G durante la conducción para elegir el siguiente depósito.
货运编组	Freight formation	貨物列車の編成	화물 열차 편성	Composición de mercancías
货车节数	Wagon count	貨車数	화차 수	Número de vagones
单节货车长度	Wagon length	貨車の長さ	화차 길이	Longitud del vagón
每节载重	Payload per wagon	貨車あたりの積載量	화차당 적재량	Carga por vagón
货车类型	Wagon type	貨車の種類	화차 종류	Tipo de vagón
集装箱	Containers	コンテナ	컨테이너	Contenedores
矿石	Ore	鉱石	광석	Mineral
罐体	Tank	タンク	탱크	Cisterna
轨道与站间距随联机房间同步。	Track layout and station spacing are shared by the room.	線路と駅間距離はルームで共有されます。	선로와 역 간 거리는 방에서 공유됩니다.	El trazado y la distancia entre estaciones se comparten en la sala.
无法应用新的轨道设置。	Unable to apply the new track settings.	新しい線路設定を適用できません。	새 선로 설정을 적용할 수 없습니다.	No se pudo aplicar la nueva configuración de vías.
铁路驾驶	Rail driving	鉄道運転	철도 운전	Conducción ferroviaria
铁路站序	Railway stops	鉄道の停車駅	철도 정차역	Paradas ferroviarias
云海货运	Yunhai Freight	雲海貨物	윈하이 화물	Yunhai Mercancías
节货车	Freight wagons	両の貨車	량의 화차	vagones de mercancías
载货	Payload	積載量	적재량	Carga útil
总重	Gross mass	総重量	총중량	Masa bruta
车辆段方向	Toward depot	車両基地方面	차량기지 방면	Hacia el depósito
距接轨	To junction	合流まで	합류 지점까지	Hasta la unión
空气制动	Air brake	空気ブレーキ	공기 제동	Freno neumático
全真 · Q	Simulation · Q	シミュレーション · Q	시뮬레이션 · Q	Simulación · Q
简易 · Q	Simple · Q	簡易 · Q	간편 · Q	Simple · Q
追随 · Z	Chase · Z	追従 · Z	추적 · Z	Seguimiento · Z
侧面 · Z	Side · Z	側面 · Z	측면 · Z	Lateral · Z
车头 · Z	Front · Z	先頭 · Z	전면 · Z	Frontal · Z
俯瞰 · Z	Overhead · Z	俯瞰 · Z	조감 · Z	Cenital · Z
自由 · F	Free · F	自由視点 · F	자유 시점 · F	Libre · F
施闸 · B	Apply air · B	空気ブレーキ · B	공기 제동 · B	Aplicar aire · B
缓解 · N	Release air · N	ブレーキ緩解 · N	공기 제동 완해 · N	Soltar freno · N
动力 · E	Power · E	動力 · E	동력 · E	Potencia · E
加速 · W	Accelerate · W	加速 · W	가속 · W	Acelerar · W
制动 · S	Brake · S	ブレーキ · S	제동 · S	Frenar · S
动力已切断	Power cut off	動力遮断	동력 차단	Potencia desconectada
已停车	Stopped	停車中	정차 중	Detenido
铁路快捷键	Rail keyboard shortcuts	鉄道ショートカット	철도 단축키	Atajos ferroviarios
按住 W 加速 · 按住 S 制动	Hold W to accelerate · Hold S to brake	W 長押しで加速 · S 長押しで制動	W 길게 눌러 가속 · S 길게 눌러 제동	Mantén W para acelerar · Mantén S para frenar
W/S 牵引挡位 · X 归零	W/S traction notches · X neutral	W/S で力行段 · X で中立	W/S 견인 단계 · X 중립	W/S puntos de tracción · X neutro
W/S 牵引与制动挡位 · X 归零	W/S traction and brake notches · X neutral	W/S で力行・制動段 · X で中立	W/S 견인·제동 단계 · X 중립	W/S puntos de tracción y freno · X neutro
B/N 施闸/缓解 · E 动力	B/N apply/release air · E power	B/N で空気ブレーキ・緩解 · E で動力	B/N 공기 제동·완해 · E 동력	B/N aplicar/soltar freno · E potencia
Q 切换模式 · R 换向 · Space 紧急制动	Q mode · R reverse · Space emergency brake	Q でモード切替 · R で進行方向切替 · Space で非常ブレーキ	Q 모드 전환 · R 방향 전환 · Space 비상 제동	Q modo · R invertir marcha · Espacio freno de emergencia
V 驾驶室 · Z 外部视角 · F 自由视角	V cab · Z exterior views · F free camera	V で運転室 · Z で外部視点 · F で自由視点	V 운전실 · Z 외부 시점 · F 자유 시점	V cabina · Z vistas exteriores · F cámara libre
拖动观察 · IJKL 平移 · U/O 升降	Drag to look · IJKL to move · U/O for height	ドラッグで見回す · IJKL で移動 · U/O で昇降	드래그해 둘러보기 · IJKL 이동 · U/O 높이 조절	Arrastra para mirar · IJKL para moverte · U/O para subir o bajar
移动自由视角	Move the free camera	自由視点を移動	자유 시점 이동	Mover cámara libre
向前移动	Move forward	前へ移動	앞으로 이동	Mover hacia delante
向后移动	Move backward	後ろへ移動	뒤로 이동	Mover hacia atrás
向左移动	Move left	左へ移動	왼쪽으로 이동	Mover a la izquierda
向右移动	Move right	右へ移動	오른쪽으로 이동	Mover a la derecha
向上移动	Move up	上へ移動	위로 이동	Subir
向下移动	Move down	下へ移動	아래로 이동	Bajar
动力与传动	Engine and transmission	動力と変速機	동력 및 변속기	Motor y transmisión
轮胎与制动	Tires and brakes	タイヤとブレーキ	타이어 및 브레이크	Neumáticos y frenos
湿地排水声	Wet-road tire spray	濡れた路面の水しぶき	젖은 노면의 물보라	Salpicaduras de los neumáticos
砂石与松软路面	Gravel and loose surfaces	砂利と軟らかい路面	자갈 및 연약한 노면	Grava y superficies sueltas
轮胎侧滑声	Tire skid	タイヤの横滑り音	타이어 미끄러짐 소리	Derrape de neumáticos
刹车摩擦声	Brake friction	ブレーキの摩擦音	브레이크 마찰음	Fricción de frenos
重型车气刹声	Heavy-vehicle air brake	大型車のエアブレーキ音	대형 차량 공기 브레이크	Freno neumático de vehículos pesados
雨刮摩擦声	Wiper friction	ワイパーの摩擦音	와이퍼 마찰음	Fricción de los limpiaparabrisas
音乐和声层	Music harmony	音楽の和音	음악 화음	Armonía musical
音乐节奏层	Music percussion	音楽の打楽器	음악 타악기	Percusión musical
控制滚动、排水、砂石及侧滑的总音量。	Controls overall rolling, spray, gravel and skid volume.	走行音、水しぶき、砂利、横滑りの全体音量を調整します。	구름, 물보라, 자갈, 미끄러짐 소리의 전체 음량을 조절합니다.	Controla el volumen general de rodadura, salpicaduras, grava y derrape.
调节轮胎划过湿路时的排水声。雨滴音量在风声与雨声中调整。	Adjusts tire spray on wet roads. Use Wind and rain for raindrops.	濡れた路面の水しぶきを調整します。雨粒は「風と雨」で調整します。	젖은 노면의 타이어 물보라를 조절합니다. 빗방울은 바람 및 비에서 조절합니다.	Ajusta las salpicaduras en carreteras mojadas. Ajusta las gotas en Viento y lluvia.
调节车轮压过砂石和松软路面的声音。	Adjusts the sound of wheels on gravel and loose surfaces.	砂利や軟らかい路面を走る車輪の音を調整します。	자갈이나 연약한 노면을 지나는 바퀴 소리를 조절합니다.	Ajusta el sonido de las ruedas sobre grava y superficies sueltas.
调节轮胎失去抓地力时的摩擦声。	Adjusts friction noise when tires lose grip.	タイヤがグリップを失った時の摩擦音を調整します。	타이어가 접지력을 잃을 때의 마찰음을 조절합니다.	Ajusta el ruido de fricción cuando los neumáticos pierden agarre.
调节低速机械制动时的摩擦声。	Adjusts mechanical brake friction at low speed.	低速時の機械ブレーキの摩擦音を調整します。	저속에서 기계식 제동 시의 마찰음을 조절합니다.	Ajusta la fricción del freno mecánico a baja velocidad.
调节重型车松开气刹时的放气声，受车内设备音量控制。	Adjusts the air release when heavy vehicles release the brakes. The cabin equipment volume also applies.	大型車のブレーキ解除時の排気音を調整します。車内装備の音量も適用されます。	대형 차량의 공기 브레이크 해제음을 조절합니다. 실내 장비 음량도 적용됩니다.	Ajusta la descarga de aire al soltar el freno de un vehículo pesado. También se aplica el volumen del equipo de cabina.
调节雨刮运行时的摩擦声，受车内设备音量控制。	Adjusts wiper friction. The cabin equipment volume also applies.	ワイパーの摩擦音を調整します。車内装備の音量も適用されます。	와이퍼 마찰음을 조절합니다. 실내 장비 음량도 적용됩니다.	Ajusta la fricción de los limpiaparabrisas. También se aplica el volumen del equipo de cabina.
调节背景音乐持续铺底的和弦。	Adjusts the sustained chords in background music.	BGM の持続和音を調整します。	배경 음악에서 지속되는 화음의 음량을 조절합니다.	Ajusta los acordes sostenidos de la música de fondo.
调节背景音乐的鼓点与高频节拍。	Adjusts the drums and high percussion in background music.	BGM のドラムと高音域の打楽器を調整します。	배경 음악의 드럼과 고음 타악기 음량을 조절합니다.	Ajusta los tambores y la percusión aguda de la música de fondo.
铁路混音	Railway audio mix	鉄道サウンドミックス	철도 음향 믹싱	Mezcla de audio ferroviario
混音	Mix	ミックス	믹싱	Mezcla
关闭混音	Close mix	ミックスを閉じる	믹싱 닫기	Cerrar mezcla
车站样式	Station style	駅の形式	역 형식	Estilo de estación
地铁站	Metro station	地下鉄駅	지하철역	Estación de metro
铁路客运站	Passenger rail terminal	鉄道旅客駅	철도 여객역	Estación de trenes de pasajeros
车站出入口数量	Station entrances	駅の出入口数	역 출입구 수	Accesos de la estación
调整列车在站台和隧道中的反射声，设为 0 可关闭。	Adjust train reflections at stations and in tunnels. Set to 0 to disable.	駅やトンネル内の列車の反響を調整します。0 で無効。	승강장과 터널에서 열차 반향을 조절합니다. 0으로 설정하면 꺼집니다.	Ajusta el eco del tren en estaciones y túneles. Ponlo a 0 para desactivarlo.
首车门位	First car	先頭車の扉	선두 차량 문	Puertas del primer coche
向内对开	Inward swing	内開き	안쪽 여닫이	Apertura interior
双扇平移	Sliding pair	両開き引き戸	양쪽 미닫이	Doble corredera
中心间距	Door spacing	扉の中心間隔	출입문 중심 간격	Distancia entre centros
过街天桥 · 沿黄色引导线前往站前路	Footbridge · Follow the yellow line to Station Road	歩道橋 · 黄色の線に沿って駅前通りへ	육교 · 노란 선을 따라 역 앞 도로로 이동하세요	Pasarela · Sigue la línea amarilla hasta la calle de la estación
沿黄色引导线前往站前路	Follow the yellow line to Station Road	黄色の線に沿って駅前通りへ	노란 선을 따라 역 앞 도로로 이동하세요	Sigue la línea amarilla hasta la calle de la estación
轮轨摩擦音量	Wheel–rail friction	車輪とレールの摩擦音	차륜 마찰음	Fricción rueda-carril
调整钢轮滚动的摩擦声和过弯时的轮缘啸叫，保留接缝敲击声。	Adjust wheel friction and curve squeal independently of rail joint impacts.	継ぎ目の音を保ったまま、車輪の摩擦音とカーブのきしみ音を調整します。	이음매 충격음과 별도로 바퀴 마찰음과 커브 소리를 조절합니다.	Ajusta el roce y el chirrido en curvas sin afectar a los golpes en las juntas.
行车回声	Rail echo	走行時の反響	주행 반향	Eco ferroviario
列车动力音量	Train traction volume	列車の駆動音量	열차 구동음 음량	Volumen de tracción del tren
轮轨音量	Wheel and rail volume	車輪とレールの音量	차륜 및 선로 음량	Volumen de ruedas y rieles
列车制动音量	Train brake volume	列車の制動音量	열차 제동음 음량	Volumen de frenos del tren
车门提示音量	Door chime volume	ドアチャイムの音量	출입문 알림음 음량	Volumen del aviso de puertas
铁路鸣笛音量	Train horn volume	列車の警笛音量	열차 경적 음량	Volumen de la bocina del tren
铁路音乐音量	Railway music volume	鉄道 BGM の音量	철도 음악 음량	Volumen de música ferroviaria
返回停车场主路	Return to the garage main road	駐車場の幹線道路に戻る	주차장 간선 도로로 돌아가기	Volver a la vía principal del aparcamiento
线路结构	Track structure	線路構造	선로 구조	Estructura de la vía
地面路基	Ground-level track	地上路盤	지상 노반	Vía a nivel del suelo
连续高架桥	Continuous viaduct	連続高架橋	연속 고가교	Viaducto continuo
桥面抬升	Deck elevation	橋面の高さ	교량 상판 높이	Elevación del tablero
无接触网 · 内燃货运	No contact wires · Diesel freight	架線なし・ディーゼル貨物	가선 없음 · 디젤 화물	Sin catenaria · Carga diésel
高架保留机场下穿净空。站距不足时保持正线。无接触网的货运自动使用内燃机车。	Viaducts keep the airport underpass clear. Short station gaps retain only the main line. Freight trains use diesel without overhead wires.	高架でも空港の地下道を確保します。駅間が短いと本線のみになります。架線のない貨物列車はディーゼル機関車を使用します。	고가선은 공항 지하 통로를 확보합니다. 역 간격이 짧으면 본선만 유지합니다. 전차선이 없으면 화물 열차는 디젤 기관차를 사용합니다.	Los viaductos dejan libre el paso inferior del aeropuerto. Con estaciones cercanas solo se mantiene la vía principal. Sin catenaria los trenes de carga usan diésel.
道岔：正线 · T	Points: main line · T	分岐：本線 · T	분기기: 본선 · T	Desvío: vía principal · T
道岔：侧线 · T	Points: siding · T	分岐：側線 · T	분기기: 측선 · T	Desvío: vía secundaria · T
驶入车场 · G	Enter next depot · G	車両基地に進入 · G	차량기지 진입 · G	Entrar al próximo depósito · G
取消进场 · G	Cancel depot entry · G	車両基地への進入を取消 · G	차량기지 진입 취소 · G	Cancelar entrada al depósito · G
车场道岔已锁定	Depot points locked	車両基地の分岐を固定	차량기지 분기기 잠김	Agujas del depósito bloqueadas
距车场道岔 {distance} m	Depot turnout in {distance} m	車両基地の分岐まで {distance} m	차량기지 분기기까지 {distance} m	Desvío al depósito a {distance} m
车场进路 · 全列出场后恢复正线	Depot route · Main line resumes once the train clears the exit	車両基地進路 · 全車両が出口を通過すると本線に復帰	차량기지 경로 · 열차가 모두 빠져나오면 본선 복귀	Trayecto por el depósito · Vuelta a la vía principal al salir el tren completo
下次道岔选择侧线，全列通过后切换。	Siding selected for the next turnout. The route changes after the whole train clears the points.	次の分岐は側線です。編成全体が分岐を通過してから切り替えます。	다음 분기에서 측선을 선택합니다. 열차 전체가 분기기를 통과한 후 전환합니다.	Vía secundaria seleccionada para el próximo desvío. Cambia cuando todo el tren haya pasado.
下次道岔选择正线，全列通过后切换。	Main line selected for the next turnout. The route changes after the whole train clears the points.	次の分岐は本線です。編成全体が分岐を通過してから切り替えます。	다음 분기에서 본선을 선택합니다. 열차 전체가 분기기를 통과한 후 전환합니다.	Vía principal seleccionada para el próximo desvío. Cambia cuando todo el tren haya pasado.
内燃机车	Diesel locomotive	ディーゼル機関車	디젤 기관차	Locomotora diésel
无需接触网	No contact wires needed	架線不要	가선 불필요	Sin necesidad de catenaria
高架	Viaduct	高架	고가교	Viaducto
铁路走廊 · 高架桥与道岔	Rail corridors · Viaducts and points	鉄道回廊・高架橋と分岐	철도 회랑 · 고가교와 분기기	Corredores ferroviarios · Viaductos y desvíos
车站站台	Station platform	駅のホーム	역 승강장	Andén de la estación
区间正线	Main tracks	本線	본선	Vías principales
1F 出租车站	1F Taxi stand	1F タクシー乗り場	1F 택시 승강장	1F Taxis
1F 接待厅	1F Reception	1F 受付	1F 안내 홀	1F Recepción
B1 安检检票 → B2 候车 → B5 站台	B1 Security & gates → B2 Waiting → B5 Platforms	B1 保安検査・改札 → B2 待合室 → B5 ホーム	B1 보안 검색 및 개찰 → B2 대합실 → B5 승강장	B1 Control y tornos → B2 Espera → B5 Andenes
车库 B3 / B4 · 乘公共电梯或走盘旋坡道	B3 / B4 Parking · Public lift or spiral ramp	B3 / B4 駐車場 · 公共エレベーターまたはらせんスロープ	B3 / B4 주차장 · 공용 승강기 또는 나선형 경사로	B3 / B4 Aparcamiento · Ascensor público o rampa en espiral
直通线	Through track	通過線	통과 선로	Vía de paso
入口侧站台	Entrance-side platform	入口側ホーム	입구 쪽 승강장	Andén del lado de la entrada
外侧站台	Outer platform	外側ホーム	바깥쪽 승강장	Andén exterior
进站 · ↵	Stop · ↵	停車 · ↵	정차 · ↵	Parar · ↵
过站 · Y	Pass · Y	通過 · Y	통과 · Y	Pasar · Y
选站台	Select platform	ホーム選択	승강장 선택	Elegir andén
进站道岔已锁定	Approach locked	進路鎖錠中	진입 경로 잠김	Entrada bloqueada
检修库	Maintenance bay	検修庫	정비고	Nave de mantenimiento
城市快起型	Urban metro	都市型メトロ	도시형 전동차	Metro urbano
市域快线型	Regional rapid metro	広域快速メトロ	광역 급행 전동차	Metro regional rápido
紫线涂装 · 短车鼻 · 高频站间启停	Purple livery · Short nose · Frequent stops	紫の帯・短い先頭部・高頻度停車	보라색 도색 · 짧은 전두부 · 잦은 정차	Librea púrpura · Morro corto · Paradas frecuentes
琥珀腰线 · 渐缩车头 · 市域长距离运行	Amber stripe · Tapered cab · Longer trips	琥珀の帯・流線形先頭部・長距離運転	호박색 띠 · 유선형 선두부 · 장거리 운행	Franja ámbar · Cabina afilada · Viajes largos
隐藏界面 · 0	Hide HUD · 0	表示を隠す · 0	화면 숨기기 · 0	Ocultar panel · 0
显示界面 · 0	Show HUD · 0	表示を戻す · 0	화면 표시 · 0	Mostrar panel · 0
本次发车	Departure	発車まで	이번 출발	Salida
对向下一班	Next opposite train	対向列車の到着	다음 반대편 열차	Próximo en sentido contrario
车门	Doors	ドア	출입문	Puertas
施闸 / 缓解	Apply / release	制動 / 緩解	제동 / 해제	Frenar / soltar
切换模式	Switch mode	モード切替	모드 전환	Cambiar modo
外部视角	Exterior	車外視点	외부 시점	Exterior
牵引与制动	Power / brake	力行・制動	동력 / 제동	Tracción y freno
牵引挡位	Power notch	力行ノッチ	동력 단계	Punto de tracción
按住加速 / 制动	Hold to accelerate / brake	長押しで加速 / 制動	길게 눌러 가속 / 제동	Mantén para acelerar / frenar
归零	Neutral	中立	중립	Neutro
换向	Reverse	方向切替	방향 전환	Invertir
自由视角	Free camera	自由視点	자유 시점	Cámara libre
驾驶室	Cab	運転室	운전실	Cabina
动力	Power	電源	동력	Potencia
暂停发车	Held	発車見合わせ	출발 보류	En espera
准备发车	Preparing	発車準備中	출발 준비 중	Preparando salida
手动发车	Manual	手動発車	수동 출발	Manual
本站终到	Terminates here	当駅止まり	종착역	Fin de trayecto
号站台	Platform	番のりば	번 승강장	Andén
下一班到站	Next arrival	次の到着	다음 도착	Próxima llegada
对向发车	Opposite departure	対向列車の発車	반대편 출발	Salida en sentido contrario
暂无班次	No service	列車情報なし	운행 정보 없음	Sin servicio
候车	Waiting	待ち時間	대기	Espera
材质、阴影与倒影	Materials, shadows & reflections	質感・影・映り込み	재질, 그림자와 반사	Materiales, sombras y reflejos
材质法线与粗糙度	Surface normals & roughness	表面の法線と粗さ	표면 법선과 거칠기	Normales y rugosidad
环境反光	Environment reflections	環境の映り込み	환경 반사	Reflejos del entorno
阴影柔和度	Shadow softness	影の柔らかさ	그림자 부드러움	Suavidad de sombras
环境光遮蔽	Ambient occlusion	アンビエントオクルージョン	앰비언트 오클루전	Oclusión ambiental
接触阴影	Contact shadows	接触影	접촉 그림자	Sombras de contacto
水面平面倒影	Planar water reflections	水面の平面反射	수면 평면 반사	Reflejos planos del agua
倒影刷新间隔	Reflection update interval	反射の更新間隔	반사 갱신 간격	Intervalo de actualización del reflejo
电影调色与镜头	Color grading & lens	カラーグレーディングとレンズ	색 보정 및 렌즈	Etalonaje y lente
ACES 调色风格	ACES color grade	ACES カラースタイル	ACES 색감	Estilo de color ACES
调色强度	Grade intensity	カラー調整の強さ	색 보정 강도	Intensidad del estilo
画面曝光	Exposure	露出	노출	Exposición
高光泛光	Highlight bloom	ハイライトのにじみ	하이라이트 블룸	Resplandor
逆光光束	Sun shafts	光芒	햇살 빛줄기	Rayos de sol
镜头动态模糊	Camera motion blur	カメラのモーションブラー	카메라 동작 흐림	Desenfoque de movimiento
空气与天气粒子	Air & weather particles	大気と天気の粒子	대기 및 날씨 입자	Partículas del aire y del clima
雨雪粒子数量	Rain & snow particles	雨と雪の粒子量	비와 눈 입자 수	Partículas de lluvia y nieve
空气微粒数量	Airborne particles	空気中の微粒子	공기 중 입자 수	Partículas en suspensión
导出所选预设 JSON	Export selected preset JSON	選択中のプリセットを JSON に書き出す	선택한 프리셋 JSON 내보내기	Exportar preajuste seleccionado a JSON
已导出所选预设。	Selected preset exported.	選択中のプリセットを書き出しました。	선택한 프리셋을 내보냈습니다.	Se exportó el preajuste seleccionado.
画质差异	Graphics differences	画質の違い	그래픽 차이	Diferencias gráficas
当前值 → 预设值	Current → Preset	現在値 → プリセット値	현재 값 → 프리셋 값	Actual → Preajuste
参数说明与画面对比	Details & visual comparison	設定の説明と画面比較	설명 및 화면 비교	Detalles y comparación visual
展开时的画面	When opened	開いたとき	열었을 때	Al abrir
当前画面	Current view	現在の画面	현재 화면	Vista actual
设置期间镜头静止。返回旅程后转动视角，或沿道路移动即可观察模糊效果。	The camera is still in settings. Return to the journey and turn or move along the road to see motion blur.	設定中はカメラが静止します。戻って視点を回すか、道路を進むとブラーを確認できます。	설정 중에는 카메라가 정지합니다. 돌아가서 시점을 돌리거나 도로를 따라 움직여 흐림 효과를 확인하세요.	La cámara está quieta en los ajustes. Vuelve al viaje y gira la vista o avanza para ver el desenfoque.
仅应用画质	Apply graphics only	画質のみ適用	그래픽만 적용	Aplicar solo los gráficos
导出当前画质 JSON	Export current graphics as JSON	現在の画質設定を JSON に書き出す	현재 그래픽을 JSON으로 내보내기	Exportar gráficos actuales a JSON
已应用画质，当前旅程和位置已保留。	Graphics applied. Your journey and position are unchanged.	画質を適用しました。現在の旅と位置はそのままです。	그래픽을 적용했습니다. 현재 여정과 위치는 그대로입니다.	Se aplicaron los gráficos. Tu viaje y tu posición se mantienen.
已导出画质、帧率上限和云层开关。	Exported graphics settings, frame-rate limit and cloud toggle.	画質設定、フレームレート上限、雲の表示設定を書き出しました。	그래픽 설정, 프레임 제한과 구름 표시 설정을 내보냈습니다.	Se exportaron los gráficos, el límite de FPS y la visibilidad de las nubes.
仅包含画质、帧率上限和云层开关。	Includes only graphics settings, the frame-rate limit and the cloud toggle.	画質設定、フレームレート上限、雲の表示設定のみを含みます。	그래픽 설정, 프레임 제한과 구름 표시 설정만 포함합니다.	Solo incluye los gráficos, el límite de FPS y la visibilidad de las nubes.
画质预设格式或参数范围不正确。当前设置未改变。	Invalid graphics preset format or out-of-range value. Current settings are unchanged.	画質プリセットの形式が無効か、値が範囲外です。現在の設定は変更されていません。	그래픽 프리셋 형식이 잘못되었거나 값이 범위를 벗어났습니다. 현재 설정은 그대로입니다.	El formato del preajuste gráfico es incorrecto o hay valores fuera de rango. Se conservan los ajustes actuales.
自适应目标帧率	Adaptive frame rate target	自動調整の目標フレームレート	자동 조절 목표 프레임률	Frecuencia objetivo del ajuste automático
最低渲染比例	Minimum render scale	最小描画倍率	최소 렌더링 비율	Escala mínima de renderizado
手动上限	Manual maximum	手動設定の上限	수동 상한	Máximo manual
自适应下限	Adaptive minimum	自動調整の下限	자동 조절 하한	Mínimo adaptable
画面色温	Color temperature	色温度	색온도	Temperatura de color
画面饱和度	Saturation	彩度	채도	Saturación
画面对比度	Contrast	コントラスト	대비	Contraste
镜头暗角	Vignette	周辺減光	비네팅	Viñeteado
胶片颗粒	Film grain	フィルム粒子	필름 그레인	Grano de película
放大对比	Enlarge comparison	拡大して比較	확대 비교	Ampliar comparación
关闭对比	Close comparison	比較を閉じる	비교 닫기	Cerrar comparación
拖动分界线或按左右方向键对比画面	Drag the divider or use the left and right arrow keys to compare views	境界線をドラッグするか、左右の矢印キーを押して画面を比較できます	구분선을 드래그하거나 좌우 방향키로 화면을 비교하세요	Arrastra la línea o usa las flechas izquierda y derecha para comparar las imágenes
恢复此项默认值	Reset this setting to default	この項目を初期値に戻す	이 항목을 기본값으로 복원	Restablecer este ajuste
恢复展开时的数值	Restore value at opening	開いたときの値に戻す	펼쳤을 때의 값으로 복원	Recuperar el valor al abrir
受帧率上限限制，实际目标为	The frame-rate limit caps the target at	フレームレート上限により実際の目標は	프레임 제한에 따른 실제 목표	El límite de fotogramas reduce el objetivo a
下限为 100%，渲染比例已锁定。降低下限可自动调节。	At a 100% minimum the scale is fixed. Lower the minimum to allow adjustment.	下限が 100% のため描画倍率は固定です。下限を下げると自動調整できます。	하한이 100%여서 렌더링 비율이 고정됩니다. 하한을 낮추면 자동 조절됩니다.	El mínimo del 100% fija la escala de renderizado. Redúcelo para permitir el ajuste automático.
待应用	Pending	未適用	적용 대기	Pendientes
撤销修改	Undo edits	変更を取り消す	변경 취소	Deshacer
定位应用按钮，确认后返回起点	Go to Apply. Confirming returns you to the start.	適用ボタンに移動します。確定すると出発点に戻ります。	적용 버튼으로 이동합니다. 확인하면 출발점으로 돌아갑니다.	Ir al botón Aplicar. Al confirmar vuelves al inicio.
自适应渲染	Adaptive rendering	描画の自動調整	렌더링 자동 조절	Renderizado adaptativo
色彩与胶片	Color and film	色彩とフィルム	색상 및 필름	Color y película
`;
