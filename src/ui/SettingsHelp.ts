import { graphicsControls, graphicsLabel } from '../game/GraphicsSettings';

const explanations: Record<string, string> = {
  'water-level': '以起点机场为基准，负值表示水面低于机场。调高水位会淹没部分浅滩。',
  'water-coverage': '无尽海洋中，占比越高，海岛越少。河道会随占比加宽，湖泊和海湾也会扩大。交通设施周围仍保留陆地。',
  'shore-city-density': '控制适合建造房屋的水岸地块中有多少会生成建筑。设为 0% 可关闭滨水建筑。',
  'nature-volume': '控制鸟鸣、虫鸣、沿岸浪声和服务区环境声。浪声随离岸距离和高度减弱。',
  'master-volume': '控制所有游戏声音。0% 会停止音频输出；声音测试也受此项控制。',
  'sfx-volume': '同时调整车辆、环境、交通和设备声音；不改变背景音乐与独立测试音。',
  'music-volume': '控制车载电台与背景音乐总音量，不改变驾驶音效。',
  'tire-volume': '控制滚动、排水、砂石及侧滑的总音量。',
  'wet-tire-volume': '调节轮胎划过湿路时的排水声。雨滴音量在风声与雨声中调整。',
  'gravel-volume': '调节车轮压过砂石和松软路面的声音。',
  'skid-volume': '调节轮胎失去抓地力时的摩擦声。',
  'brake-volume': '调节低速机械制动时的摩擦声。',
  'air-brake-volume': '调节重型车松开气刹时的放气声，受车内设备音量控制。',
  'wiper-volume': '调节雨刮运行时的摩擦声，受车内设备音量控制。',
  'music-harmony-volume': '调节背景音乐持续铺底的和弦。',
  'music-rhythm-volume': '调节背景音乐的鼓点与高频节拍。',
  'horn-focus': '鸣笛时压低音乐与环境声的比例。0% 不压低背景，本车和 NPC 喇叭的音量另行调整。',
  'cabin-isolation': '关窗时减少车外环境声。开窗、开门或打开敞篷会减弱隔音效果。',
  'music-ducking': '加速或碰撞时给音效让出空间；越高音乐暂时越轻，松油门后逐渐恢复。',
  'terrain-follow': '越高越倾向沿自然山势布线，减少不必要的高桥。最大坡度、弯道与地形仍会限制路线。应用世界设置后生效。',
  'bridge-height': '普通路线规划的目标桥高，不是硬上限；谷地跨度与道路坡度约束可能使实际桥更高。应用世界设置后生效。',
  'render-scale': '改变 3D 渲染分辨率，界面保持清晰。200% 约需绘制四倍像素；卡顿时优先降低。',
  'road-texture': '提高路面纹理清晰度会增加显存占用；远景由缩小纹理自动过滤。低配可选较低分辨率。',
  'road-relief': '控制路面凹凸着色细节；关闭可减少像素计算，不改变道路碰撞或抓地力。',
  'road-filtering': '提高斜视远处路面的清晰度；越高纹理采样成本越高，实际档位受显卡上限限制。',
  'model-load-budget': '每帧用于生成精细车辆模型的目标时间。较低可减少生成尖峰，但替换粗模更慢；单个模型不可中断。',
  'model-preload-distance': '提前生成附近车辆精模的距离。较大减少接近时的模型切换，但增加提前计算与缓存需求。',
  'terrain-upload-budget': '限制每帧处理地形上传的目标时间；较低更平稳，但地块补齐更慢，单块上传可能超出预算。',
  'terrain-upload-limit': '每帧最多上传的地块数，同时受上传时间预算限制。低配可降低以分散加载负担。',
  'terrain-preload': '沿前进方向提前准备地形；较大适合高速驾驶，但需要更多内存与生成工作。',
  'steering-directness': '0% 完全渐进打舵，100% 按键立即给出目标转向；中间值混合两者。高速建议保持较低。',
  'steering-response': '渐进转向部分接近目标的速度；越高打方向越快。即时转向权重为 100% 时此项影响很小。',
  'steering-assist-strength': '调节高速转向限幅强度；越高高速越稳定、转弯半径越大，需开启随速度增大转弯半径。',
  'turning-radius': '自定义低速转弯半径，需开启自定义选项。越小转弯越急，高速辅助仍可能扩大实际半径。',
  'road-grip': '基础路面抓地力，雨雪与路外表面会继续修正。较低更易侧滑；关闭漂移后仍抑制横向侧滑。',
  'drift-min-speed': '主动手刹漂移的最低车速，越高越不容易误触发；低于此速度仍能用手刹减速。',
  'drift-delay': '持续按住手刹多久才允许进入主动漂移，增大可避免短按导致侧滑。',
  'traffic-headway': 'NPC 根据前车速度与减速趋势保持车距；越大越提前减速。雨雪抓地力会进一步限制刹车能力。',
  'traffic-braking': 'NPC 最大减速度，实际值受轮胎抓地力限制。突然切入且距离不足时仍可能碰撞。',
  'traffic-laneChanges': '控制变道意愿和冷却速度。NPC 比较相邻车道拥堵与后车接近速度，先打灯再平顺变道；0 禁止主动变道。',
};

export function parameterExplanation(input: HTMLInputElement): string {
  const body = input.dataset.help ?? explanations[input.id]
    ?? (input.id.endsWith('-volume') ? '独立调整这一声音层，0% 静音；仍受总音量及所属的音乐或音效总线控制。' : '');
  const range = (graphicsControls as readonly string[]).includes(input.id) ? `默认：${graphicsLabel(input.id, Number(input.defaultValue))}。滑动时上方显示实际档位。`
    : `默认 ${input.defaultValue}；范围 ${input.min}–${input.max}，步长 ${input.step || 1}。单位见上方读数。`;
  return `${body}${body ? ' ' : ''}${range}`;
}
