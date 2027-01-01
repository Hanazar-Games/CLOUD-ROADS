import type { Noise } from './Noise';

const smooth = (v: number) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};

const spacingFor = (density: number) => 2200 / (.6 + .4 * density);

// Invert the field warp at the active cone northwest of the starting road.
export function startingCrater(noise: Noise, density: number) {
  const u = -.5 + noise.sample(-5.3, -7.1 + 43) * .075;
  const v = -.5 + noise.sample(-6.7 + 37, -3.1) * .075;
  let a = u, b = v;
  for (let i = 0; i < 5; i++) {
    const x = a * .7, z = b * .7;
    a = u - .09 * noise.sample(x, z);
    b = v - .09 * noise.sample(x - 15, z + 37);
  }
  const spacing = spacingFor(density);
  return { x: 128 + a * spacing, z: 128 + b * spacing };
}

// Each apron fades to zero before the cell boundary, including the radial erosion.
export function volcanicRelief(noise: Noise, x: number, z: number, density: number) {
  const spacing = spacingFor(density);
  const a = (x - 128) / spacing, b = (z - 128) / spacing;
  const u = a + .09 * noise.sample(a * .7, b * .7), v = b + .09 * noise.sample(a * .7 - 15, b * .7 + 37);
  const i = Math.floor(u), j = Math.floor(v);
  const dx = u - i - .5 - noise.sample(i * 5.3, j * 7.1 + 43) * .075;
  const dz = v - j - .5 - noise.sample(i * 6.7 + 37, j * 3.1) * .075;
  if (dx * dx + dz * dz >= .42 ** 2) return 0;
  const scale = noise.sample(i * 3.9 - 56, j * 5.2);
  const activity = i === -1 && j === -1 ? 1 : smooth((.37 - noise.sample(i * 6.7 + 11, j * 8.9 - 51)) / .65);
  const distance = Math.sqrt(dx * dx + dz * dz);
  const radius = distance / (.365 + .04 * scale);
  if (radius >= 1) return 0;
  const radial = 6 / Math.max(distance, .025);
  const grooves = noise.ridged(dx * radial + i, dz * radial + j, 2);
  const rim = .225 + .038 * scale + .03 * noise.sample(x / 190, z / 190) + .09 * (1 - activity);
  const outer = 1 - smooth((radius - rim) / (1 - rim));
  const bowl = 1 - smooth((radius / rim - .27) / .73);
  const channels = smooth((radius - rim * .55) * 3) * (grooves - .5) * .06;
  return (610 + scale * 155) * (.14 + .86 * activity) * outer
    * (1 - .41 * activity * bowl + channels - .18 * smooth((radius - rim) * 5));
}
