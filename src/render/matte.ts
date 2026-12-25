import type { RGB } from './pieces';

/** Where the light comes from: the top left, over the paper. */
export const LX = -0.46, LY = -0.62, LZ = 0.636;

/** How much light a slope gets (nx, ny, nz: straight up from it, 1 long): 0 when it is level, up to 1 toward the light, down to -1 away from it. */
export function lightAt(nx: number, ny: number, nz: number): number {
  const v = (nx * LX + ny * LY + nz * LZ) / LZ - 1;
  return v > 0 ? Math.min(1, v * (LZ / (1 - LZ))) : Math.max(-1, v);
}

/** Paint away from the light: a deeper shade of its color, as light bounces around in it. */
export const deeper = (c: RGB): RGB => c.map((v) => v * (0.36 + 0.42 * v)) as unknown as RGB;
/** Paint toward the light: paler, but still its color. */
export const paler = (c: RGB): RGB => c.map((v) => v + (1 - v) * 0.5) as unknown as RGB;
