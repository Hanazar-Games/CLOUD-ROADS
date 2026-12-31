import { createRng } from '../world/WorldSeed';

export const stationColors = [0x167e85, 0xa76b42, 0x416e9d, 0x6a617f, 0x457354, 0xaf5345];
const skylights = [
  { half: 3.2, canopyRise: .22, profile: [0, .48, .48, 0] },
  { half: 4.8, canopyRise: .52, profile: [0, 1.55, 0] },
  { half: 6, canopyRise: .36, profile: [0, .86, 1.33, 1.48, 1.33, .86, 0] },
];

export function stationDesign(seed: number, id: number) {
  const random = createRng(seed ^ Math.imul(id + 1, 0x45d9f3b));
  const theme = Math.floor(random() * stationColors.length);
  const roof = skylights[Math.floor(random() * skylights.length)];
  return { theme, color: stationColors[theme], roof, panelWidth: 4.5 + random() * 1.8 };
}

export function skylightRise({ half, profile }: typeof skylights[number], offset: number) {
  if (Math.abs(offset) >= half) return 0;
  const t = (offset + half) * (profile.length - 1) / (2 * half), i = Math.min(profile.length - 2, Math.floor(t));
  return .38 + profile[i] + (profile[i + 1] - profile[i]) * (t - i);
}
