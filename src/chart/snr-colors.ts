/*
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of
 * the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Ported to TypeScript from the Pine Script "Adaptive SNR & S/R Pro [W.AIgo]", © win1081402:
 * https://tw.tradingview.com/script/CHcexwWm/
 */
type Rgb = readonly [red: number, green: number, blue: number];

/** A fill that lets the ground under it through by `transparency` percent. */
interface Surface {
  fill: string;
  ground: string;
  transparency: number;
}

const DARK_INK = '#0b0f17';
const LIGHT_INK = '#f8fafc';
/** WCAG AA for body text. */
const LEAST_CONTRAST = 4.5;
const MIX_STEPS = 16;

const parseColor = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

const mix = (from: Rgb, to: Rgb, share: number): Rgb => {
  const blend = (channel: 0 | 1 | 2): number =>
    Math.round(from[channel] + (to[channel] - from[channel]) * share);
  return [blend(0), blend(1), blend(2)];
};

const weigh = ([red, green, blue]: Rgb): number => 0.2126 * red + 0.7152 * green + 0.0722 * blue;

const getLuminance = ([red, green, blue]: Rgb): number => {
  const toLinear = (channel: number): number => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  return weigh([toLinear(red), toLinear(green), toLinear(blue)]);
};

const getContrast = (a: Rgb, b: Rgb): number => {
  const [dark, light] = [getLuminance(a), getLuminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

export const isDark = (color: string): boolean => weigh(parseColor(color)) < 128;

export const fade = (color: string, transparency: number): string =>
  `rgba(${parseColor(color).join(', ')}, ${1 - transparency / 100})`;

/** `color`, moved towards black or white only as far as it takes to read on the surface. */
export const makeReadable = (color: string, { fill, ground, transparency }: Surface): string => {
  const paper = mix(parseColor(fill), parseColor(ground), transparency / 100);
  const ink = parseColor(color);
  const goal = parseColor(getLuminance(paper) > 0.179 ? DARK_INK : LIGHT_INK);
  let step = 0;
  while (
    step < MIX_STEPS &&
    getContrast(mix(ink, goal, step / MIX_STEPS), paper) < LEAST_CONTRAST
  ) {
    step += 1;
  }
  return `rgb(${mix(ink, goal, step / MIX_STEPS).join(', ')})`;
};
