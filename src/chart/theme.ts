import {
  createMarketTheme,
  GRAPHITE_DARK_THEME,
  GRAPHITE_LIGHT_THEME,
  type Theme,
} from '@tradecanvas/chart';

/** Taiwan's convention, for every market: red rises, green falls. */
export const RISE_COLOR = '#f23645';
export const FALL_COLOR = '#089981';

const paint = (base: Theme): Theme => ({
  ...createMarketTheme(base, { down: FALL_COLOR, up: RISE_COLOR }),
  volumeDown: `${FALL_COLOR}80`,
  volumeUp: `${RISE_COLOR}80`,
});

export const DARK_CHART_THEME = paint(GRAPHITE_DARK_THEME);
export const LIGHT_CHART_THEME = paint(GRAPHITE_LIGHT_THEME);
