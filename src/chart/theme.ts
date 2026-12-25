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

const THEME_KEY = 'market-watch:theme';

export const isDarkTheme = ({ background }: Theme): boolean =>
  background === DARK_CHART_THEME.background;

/** The theme in use when the page was last open. */
export const readTheme = (): Theme =>
  localStorage.getItem(THEME_KEY) === 'light' ? LIGHT_CHART_THEME : DARK_CHART_THEME;

export const storeTheme = (theme: Theme): void =>
  localStorage.setItem(THEME_KEY, isDarkTheme(theme) ? 'dark' : 'light');
