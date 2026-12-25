/*
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of
 * the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Ported to TypeScript from the Pine Script "Adaptive SNR & S/R Pro [W.AIgo]", © win1081402:
 * https://tw.tradingview.com/script/CHcexwWm/
 */
import {
  IndicatorBase,
  IndicatorValueMap,
  ta,
  type DataSeries,
  type DefinedIndicatorInput,
  type IndicatorConfig,
  type IndicatorDescriptor,
  type IndicatorDrawing,
  type IndicatorOutput,
  type IndicatorPlot,
  type IndicatorPlugin,
  type IndicatorTableDrawing,
  type IndicatorValue,
  type InputsOf,
  type OHLCBar,
} from '@tradecanvas/chart';
import { fade, isDark, makeReadable } from './snr-colors.ts';
import {
  analyzeZones,
  getEvidence,
  isWithin,
  RESISTANCE,
  SUPPORT,
  type Side,
  type Signal,
  type Zone,
  type ZoneAnalysis,
} from './snr-zones.ts';

export interface SnrContext {
  /** Whether the chart draws bars that never traded, as Renko does, instead of the market's own. */
  hasMadeUpBars: () => boolean;
  /** Whether the newest bar is complete. Until then nothing on it counts. */
  isLastBarClosed: (bar: OHLCBar, config: IndicatorConfig) => boolean;
}

const TEXT_SIZES = { large: 16, normal: 13, small: 11, tiny: 10 };
const TITLE_SIZES = { large: 19, normal: 16, small: 13, tiny: 11 };
const SIZE_OPTIONS = [
  { label: '極小', value: 'tiny' },
  { label: '小', value: 'small' },
  { label: '標準', value: 'normal' },
  { label: '大', value: 'large' },
];

const INPUTS = {
  majorLength: { default: 10, kind: 'int', label: '主級轉折左右 K 線數', max: 40, min: 3 },
  minorLength: { default: 5, kind: 'int', label: '次級轉折左右 K 線數', max: 20, min: 2 },
  zoneHalfWidth: {
    default: 0.35,
    kind: 'number',
    label: '區間半寬倍率（× ATR）',
    max: 1.5,
    min: 0.08,
    step: 0.05,
  },
  mergeTolerance: {
    default: 0.8,
    kind: 'number',
    label: '同側合併容差（× ATR）',
    max: 2.5,
    min: 0.2,
    step: 0.05,
  },
  maxZones: { default: 5, kind: 'int', label: '單側最多顯示區間數', max: 10, min: 2 },
  isFlipEnabled: { default: true, label: '啟用單次極性互換（壓↔撐）' },
  isMidLineShown: { default: true, label: '顯示區間中心虛線' },
  extension: { default: 8, kind: 'int', label: '區間向右延伸 K 線數', max: 30, min: 2 },
  congestionWindow: {
    default: 20,
    kind: 'int',
    label: '價格密集重疊視窗（K 線數）',
    max: 30,
    min: 10,
  },
  isCongestionShown: { default: false, label: '獨立顯示原始密集換手帶（POC）' },
  snrPeriod: { default: 14, kind: 'int', label: '滾動 SNR／TNR 計算週期', max: 60, min: 5 },
  tnrSmoothing: { default: 3, kind: 'int', label: 'TNR 趨勢效率平滑視窗', max: 20, min: 2 },
  breakoutSnr: {
    default: 0.55,
    kind: 'number',
    label: '突破訊號最低 SNR 門檻',
    max: 0.9,
    min: 0.3,
    step: 0.05,
  },
  swingSnr: {
    default: 0.7,
    kind: 'number',
    label: '順暢波段最低 SNR 門檻',
    max: 0.95,
    min: 0.45,
    step: 0.05,
  },
  isSwingShown: { default: true, label: '顯示高順暢波段防線' },
  areBreaksMarked: { default: true, label: '顯示突破與極性互換訊號' },
  areTouchesMarked: { default: false, label: '顯示撐壓守住／受阻微點' },
  isEmaShown: { default: false, label: '疊加 EMA 10／30／52 均線' },
  isZen: { default: false, label: '禪模式（隱藏文字標籤與面板）' },
  isPanelShown: { default: true, label: '顯示遙測資訊面板' },
  panelPosition: {
    default: 'top-right',
    label: '面板位置',
    options: [
      { label: '右上角', value: 'top-right' },
      { label: '右下角', value: 'bottom-right' },
      { label: '左上角', value: 'top-left' },
    ],
  },
  panelSize: { default: 'tiny', label: '面板字體大小', options: SIZE_OPTIONS },
  labelStyle: {
    default: 'smart',
    label: '區間標籤顯示風格',
    options: [
      { label: '智慧降噪', value: 'smart' },
      { label: '全區顯示價位', value: 'prices' },
      { label: '極簡純代號', value: 'codes' },
    ],
  },
  labelAlign: {
    default: 'right',
    label: '區間標籤對齊位置',
    options: [
      { label: '靠右', value: 'right' },
      { label: '置中', value: 'center' },
      { label: '靠左', value: 'left' },
    ],
  },
  labelSize: { default: 'tiny', label: '區間標籤字體大小', options: SIZE_OPTIONS },
  areKeyLabelsBold: { default: true, label: '關鍵區間與共振標籤加粗' },
  font: {
    default: 'monospace',
    label: '字型風格',
    options: [
      { label: '等寬字型', value: 'monospace' },
      { label: '圖表字型', value: 'default' },
    ],
  },
  supportColor: { default: '#00f5d4', kind: 'color', label: '原生支撐區顏色' },
  resistanceColor: { default: '#ff2e63', kind: 'color', label: '原生阻力區顏色' },
  flippedSupportColor: { default: '#38bdf8', kind: 'color', label: '破壓轉撐區顏色' },
  flippedResistanceColor: { default: '#a855f7', kind: 'color', label: '破撐轉壓區顏色' },
  goldColor: { default: '#f4b740', kind: 'color', label: '共振 ◈／順暢防線顏色' },
} satisfies Record<string, DefinedIndicatorInput>;

type Inputs = Omit<
  InputsOf<typeof INPUTS>,
  'font' | 'labelAlign' | 'labelSize' | 'labelStyle' | 'panelPosition' | 'panelSize'
> & {
  font: 'default' | 'monospace';
  labelAlign: 'center' | 'left' | 'right';
  labelSize: keyof typeof TEXT_SIZES;
  labelStyle: 'codes' | 'prices' | 'smart';
  panelPosition: 'bottom-right' | 'top-left' | 'top-right';
  panelSize: keyof typeof TEXT_SIZES;
};

const DEFAULTS = Object.fromEntries(
  Object.entries(INPUTS).map(([name, input]) => [name, input.default]),
) as Inputs;

type Tone = 'flippedResistance' | 'flippedSupport' | 'gold' | 'resistance' | 'sky' | 'support';

type Colors = Record<Tone | 'ground' | 'neutral', string>;

/** The order of the colours in the style, for marks and averages, and in the palette, for words. */
const TONES: readonly Tone[] = [
  'support',
  'resistance',
  'flippedSupport',
  'flippedResistance',
  'gold',
  'sky',
];

/** What the colours no one changed become on a light chart. */
const LIGHT_COLORS: Record<string, string> = {
  [INPUTS.flippedResistanceColor.default]: '#7e22ce',
  [INPUTS.flippedSupportColor.default]: '#0284c7',
  [INPUTS.goldColor.default]: '#b45309',
  [INPUTS.resistanceColor.default]: '#d81b4f',
  [INPUTS.supportColor.default]: '#009e86',
};

const PANEL_LOOKS = {
  dark: { edge: '#334155', head: '#0f172a', label: '#94a3b8', paper: '#080b12', text: '#e2e8f0' },
  light: { edge: '#cbd5e1', head: '#f1f5f9', label: '#475569', paper: '#ffffff', text: '#0f172a' },
};
const PANEL_TRANSPARENCY = 8;

/** The signals drawn on the bars. One that says the same as a stronger one on its bar is left out. */
const MARKS: readonly {
  shape: IndicatorPlot['shape'];
  signal: Signal;
  text?: string;
  title: string;
  tone: Tone;
  unless: readonly Signal[];
}[] = [
  {
    shape: 'triangleUp',
    signal: 'breakUp',
    text: '突破+',
    title: '突破',
    tone: 'support',
    unless: [],
  },
  {
    shape: 'triangleDown',
    signal: 'breakDown',
    text: '跌破-',
    title: '跌破',
    tone: 'resistance',
    unless: [],
  },
  {
    shape: 'diamond',
    signal: 'flipToSupport',
    text: '壓轉撐',
    title: '壓轉撐',
    tone: 'flippedSupport',
    unless: ['breakUp'],
  },
  {
    shape: 'diamond',
    signal: 'flipToResistance',
    text: '撐轉壓',
    title: '撐轉壓',
    tone: 'flippedResistance',
    unless: ['breakDown'],
  },
  {
    shape: 'dot',
    signal: 'hold',
    title: '支撐守住',
    tone: 'support',
    unless: ['breakUp', 'flipToSupport'],
  },
  {
    shape: 'dot',
    signal: 'reject',
    title: '阻力受阻',
    tone: 'resistance',
    unless: ['breakDown', 'flipToResistance'],
  },
];
const TOUCHES: ReadonlySet<Signal> = new Set(['hold', 'reject']);
const BULLISH: ReadonlySet<Signal> = new Set(['breakUp', 'flipToSupport', 'hold']);

const AVERAGES: readonly { length: number; tone: Tone; width: number }[] = [
  { length: 10, tone: 'sky', width: 1 },
  { length: 30, tone: 'gold', width: 1 },
  { length: 52, tone: 'flippedResistance', width: 2 },
];

const ALERTS: readonly { key: Signal; message: string; title: string }[] = [
  { key: 'breakUp', message: '高信噪比向上突破阻力區', title: '高信噪比向上突破' },
  { key: 'breakDown', message: '高信噪比向下跌破支撐區', title: '高信噪比向下跌破' },
  { key: 'flipToSupport', message: '阻力被突破，轉為支撐', title: '極性互換（破壓轉撐）' },
  { key: 'flipToResistance', message: '支撐被跌破，轉為阻力', title: '極性互換（破撐轉壓）' },
  { key: 'confluentBreakUp', message: '高信噪比向上突破 ◈ 共振阻力區', title: '◈ 共振區向上突破' },
  {
    key: 'confluentBreakDown',
    message: '高信噪比向下跌破 ◈ 共振支撐區',
    title: '◈ 共振區向下跌破',
  },
  { key: 'confluentHold', message: '◈ 共振支撐區守住', title: '◈ 共振支撐守住反應' },
  { key: 'confluentReject', message: '◈ 共振阻力區受阻', title: '◈ 共振阻力受阻反應' },
];

const PLOTS: readonly IndicatorPlot[] = [
  ...MARKS.map(({ shape, signal, text, title, tone }): IndicatorPlot => ({
    color: TONES.indexOf(tone),
    key: `${signal}Mark`,
    kind: 'markers',
    position: BULLISH.has(signal) ? 'belowBar' : 'aboveBar',
    shape,
    text,
    textPaletteBy: `${signal}Words`,
    title,
  })),
  ...AVERAGES.map(({ length, tone, width }): IndicatorPlot => ({
    color: TONES.indexOf(tone),
    key: `ema${length}`,
    title: `EMA ${length}`,
    width,
  })),
];

const pickColors = (inputs: Inputs, ground: string): Colors => {
  const isGroundDark = isDark(ground);
  const adapt = (color: string): string => (isGroundDark ? color : (LIGHT_COLORS[color] ?? color));
  return {
    flippedResistance: adapt(inputs.flippedResistanceColor),
    flippedSupport: adapt(inputs.flippedSupportColor),
    gold: adapt(inputs.goldColor),
    ground,
    neutral: isGroundDark ? '#94a3b8' : '#475569',
    resistance: adapt(inputs.resistanceColor),
    sky: '#38bdf8',
    support: adapt(inputs.supportColor),
  };
};

const listTones = (colors: Colors): string[] => TONES.map((tone) => colors[tone]);

const getGrade = (zone: Zone): string => {
  const evidence = getEvidence(zone);
  if (evidence >= 13) {
    return '極強';
  }
  if (evidence >= 9) {
    return '強';
  }
  return evidence >= 6 ? '中' : '弱';
};

const getRole = ({ isFlipped, isMajor, side }: Zone): { full: string; short: string } => {
  const isResistance = side === RESISTANCE;
  if (isFlipped) {
    return isResistance
      ? { full: '破撐轉壓', short: '撐轉壓' }
      : { full: '破壓轉撐', short: '壓轉撐' };
  }
  const tier = isMajor ? '主' : '次';
  return isResistance
    ? { full: `${tier}阻力`, short: `${tier}壓` }
    : { full: `${tier}支撐`, short: `${tier}撐` };
};

/** What the last bar's drawings are made from. */
interface Scene {
  analysis: ZoneAnalysis;
  close: number;
  colors: Colors;
  formatPrice: (price: number) => string;
  inputs: Inputs;
  last: number;
}

/** The zones of a side, the nearest to the price first. */
const rankZones = ({ analysis, close }: Scene, side: Side): Zone[] =>
  analysis.zones
    .filter((zone) => zone.side === side)
    .sort((a, b) => Math.abs(a.mid - close) - Math.abs(b.mid - close));

const describeZone = (
  zone: Zone,
  { formatPrice, inputs }: Scene,
  { isInside, isNearest }: { isInside: boolean; isNearest: boolean },
): string => {
  const mark = zone.isConfluent ? '◈ ' : '';
  const price = formatPrice(zone.mid);
  const { full, short } = getRole(zone);
  if (inputs.labelStyle === 'codes') {
    return `${mark}${isInside ? '區間內' : short}`;
  }
  if (isInside) {
    return `${mark}區間內 · ${price}`;
  }
  if (isNearest) {
    return `${mark}${full} [${getGrade(zone)} · ${zone.touches}次] ${price}`;
  }
  return `${mark}${short} · ${getGrade(zone)}${inputs.labelStyle === 'prices' ? ` ${price}` : ''}`;
};

const pickZoneColor = ({ isFlipped, side }: Zone, colors: Colors): string => {
  if (side === RESISTANCE) {
    return isFlipped ? colors.flippedResistance : colors.resistance;
  }
  return isFlipped ? colors.flippedSupport : colors.support;
};

const drawZones = (scene: Scene): IndicatorDrawing[] => {
  const { analysis, close, colors, inputs, last } = scene;
  const ranks = new Map<Zone, number>();
  for (const side of [RESISTANCE, SUPPORT] as const) {
    rankZones(scene, side)
      .slice(0, inputs.maxZones)
      .forEach((zone, rank) => ranks.set(zone, rank));
  }

  return analysis.zones.flatMap((zone): IndicatorDrawing[] => {
    const isInside = isWithin(zone, close);
    if (!ranks.has(zone) && !isInside) {
      return [];
    }
    const isNearest = ranks.get(zone) === 0;
    // Zones pale with their distance, from 2.5 ATR on.
    const distance = Math.abs(zone.mid - close) / analysis.atr;
    const paling = Math.min(22, Math.max(0, Math.round(((distance - 2.5) / 5) * 22)));
    const fill = isInside ? colors.neutral : pickZoneColor(zone, colors);
    const edge = zone.isConfluent && !isInside ? colors.gold : fill;
    const isKey = isNearest || zone.isConfluent;
    const fillTransparency = Math.min(95, (isNearest || isInside ? 82 : 89) + paling);
    const end = last + inputs.extension;
    return [
      {
        align: inputs.labelAlign,
        color: fade(edge, Math.min(82, (isKey ? 18 : 48) + paling)),
        fill: fade(fill, fillTransparency),
        from: { bar: zone.startBar, value: zone.mid + zone.halfWidth },
        kind: 'box',
        lineStyle: zone.isFlipped ? 'dashed' : 'solid',
        text: inputs.isZen ? undefined : describeZone(zone, scene, { isInside, isNearest }),
        textBold: inputs.areKeyLabelsBold && (isKey || isInside),
        textColor: makeReadable(edge, {
          fill,
          ground: colors.ground,
          transparency: fillTransparency,
        }),
        textFont: inputs.font,
        textSize: TEXT_SIZES[inputs.labelSize],
        to: { bar: end, value: zone.mid - zone.halfWidth },
        width: isKey ? 2 : 1,
      },
      ...(inputs.isMidLineShown
        ? [
            {
              color: fade(fill, Math.min(86, 52 + paling)),
              from: { bar: zone.startBar, value: zone.mid },
              kind: 'line' as const,
              lineStyle: 'dotted' as const,
              to: { bar: end, value: zone.mid },
            },
          ]
        : []),
    ];
  });
};

/** The congested range, and the ends of the latest smooth swing that still hold, all in gold. */
const drawGoldBands = ({ analysis, colors, inputs, last }: Scene): IndicatorDrawing[] => {
  const { congestion, swing } = analysis;
  const bands = [];
  if (inputs.isCongestionShown && congestion) {
    const share = `${congestion.overlaps}/${inputs.congestionWindow}`;
    bands.push({ ...congestion, isDashed: true, text: `◈ 價格密集換手帶（${share}）` });
  }
  if (inputs.isSwingShown && swing) {
    const snr = swing.snr.toFixed(2);
    if (swing.isTopActive) {
      bands.push({ ...swing.top, isDashed: false, text: `順暢頂防線 · SNR ${snr}` });
    }
    if (swing.isBottomActive) {
      bands.push({ ...swing.bottom, isDashed: false, text: `順暢底防線 · SNR ${snr}` });
    }
  }
  return bands.map(({ bar, high, isDashed, low, text }) => ({
    align: 'left',
    color: fade(colors.gold, isDashed ? 35 : 32),
    fill: fade(colors.gold, isDashed ? 90 : 89),
    from: { bar, value: high },
    kind: 'box',
    lineStyle: isDashed ? 'dashed' : 'solid',
    text: inputs.isZen ? undefined : text,
    textBold: inputs.areKeyLabelsBold,
    textColor: makeReadable(colors.gold, {
      fill: colors.gold,
      ground: colors.ground,
      transparency: isDashed ? 90 : 89,
    }),
    textFont: inputs.font,
    textSize: TEXT_SIZES[inputs.labelSize],
    to: { bar: last + inputs.extension - 2, value: low },
    verticalAlign: isDashed ? 'top' : 'middle',
  }));
};

type PanelRow = [label: string, text: string, color?: string];

/** A panel of two columns; a colour given for a text is moved until it reads on the panel. */
const makePanel = (
  title: PanelRow,
  rows: PanelRow[],
  { colors, inputs, titleColor }: Pick<Scene, 'colors' | 'inputs'> & { titleColor: string },
): IndicatorTableDrawing => {
  const look = PANEL_LOOKS[isDark(colors.ground) ? 'dark' : 'light'];
  return {
    background: fade(look.paper, PANEL_TRANSPARENCY),
    borderColor: fade(look.edge, 25),
    cells: [title, ...rows].flatMap(([label, text, color], row) => {
      const isTitle = row === 0;
      const surface = {
        fill: isTitle ? look.head : look.paper,
        ground: colors.ground,
        transparency: PANEL_TRANSPARENCY,
      };
      const cell = {
        bold: isTitle,
        color: isTitle ? fade(look.head, PANEL_TRANSPARENCY) : undefined,
        font: inputs.font,
        row,
        size: (isTitle ? TITLE_SIZES : TEXT_SIZES)[inputs.panelSize],
      };
      return [
        {
          ...cell,
          align: 'left' as const,
          column: 0,
          text: label,
          textColor: isTitle ? makeReadable(titleColor, surface) : look.label,
        },
        {
          ...cell,
          align: 'right' as const,
          column: 1,
          text,
          textColor: color ? makeReadable(color, surface) : look.text,
        },
      ];
    }),
    columns: 2,
    frameColor: fade(look.edge, 25),
    kind: 'table',
    position: inputs.panelPosition,
    rows: rows.length + 1,
  };
};

const drawPanel = (scene: Scene, averages: readonly number[]): IndicatorTableDrawing => {
  const { analysis, close, colors, formatPrice, inputs } = scene;
  const { congestion, isTnrRising, snr, swing, tnr, zones } = analysis;
  const confluent = zones.filter((zone) => zone.isConfluent).length;

  const describeNearest = (side: Side, color: string): [string, string?] => {
    const zone = rankZones(scene, side).at(0);
    if (!zone) {
      return ['—'];
    }
    const percent = ((zone.mid - close) / close) * 100;
    const move = `${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%`;
    return [
      `${zone.isConfluent ? '◈ ' : ''}${formatPrice(zone.mid)} (${move} · ${getGrade(zone)})`,
      zone.isConfluent ? colors.gold : color,
    ];
  };
  const describePath = (): [string, string] => {
    const text = (state: string): string =>
      `${snr.toFixed(2)} ${state} | TNR ${tnr.toFixed(2)} ${isTnrRising ? '▲' : '▼'}`;
    if (snr >= inputs.swingSnr) {
      return [text('高順暢'), colors.support];
    }
    return snr >= 0.4 ? [text('推進'), colors.gold] : [text('雜訊'), colors.neutral];
  };
  const describeCongestion = (): [string, string?] => {
    if (!congestion) {
      return ['—'];
    }
    const range = `${formatPrice(congestion.low)}–${formatPrice(congestion.high)}`;
    return confluent > 0 ? [`◈ ${confluent} 區共振 · ${range}`, colors.gold] : [range];
  };
  const describeContext = (): PanelRow => {
    if (!inputs.isEmaShown) {
      const flipped = zones.filter((zone) => zone.isFlipped).length;
      return ['活躍結構池', `${zones.length} 區 · 互換 ${flipped}`];
    }
    const [fast, middle, slow] = averages;
    const label = 'EMA 10/30/52';
    if (fast > middle && middle > slow) {
      return [label, '多頭排列', colors.support];
    }
    return fast < middle && middle < slow
      ? [label, '空頭排列', colors.resistance]
      : [label, '震盪交織', colors.neutral];
  };

  const panel = makePanel(
    ['[W.AIgo] SNR PRO', '撐壓共振引擎', colors.gold],
    [
      ['最近阻力', ...describeNearest(RESISTANCE, colors.resistance)],
      ['最近支撐', ...describeNearest(SUPPORT, colors.support)],
      ['路徑效率', ...describePath()],
      ['密集共振 ◈', ...describeCongestion()],
      swing
        ? ['順暢防線', `SNR ${swing.snr.toFixed(2)} (${swing.isUp ? '多段' : '空段'})`, colors.gold]
        : ['順暢防線', '—'],
      describeContext(),
    ],
    { colors, inputs, titleColor: colors.support },
  );
  return confluent > 0 ? { ...panel, frameColor: fade(colors.gold, 35) } : panel;
};

/**
 * Support and resistance zones with their breaks, flips and confluence, as the TradingView script
 * draws them. It reads all the loaded bars, so loading older ones can bring back older zones.
 */
class SnrIndicator extends IndicatorBase {
  override descriptor: IndicatorDescriptor = {
    alertConditions: ALERTS,
    category: 'trend',
    defaultConfig: DEFAULTS,
    defaultStyle: ({ background }) => ({ colors: listTones(pickColors(DEFAULTS, background)) }),
    id: 'snr-zones',
    inputs: INPUTS,
    name: 'SNR 撐壓 Pro [W.AIgo]',
    placement: 'overlay',
    plots: PLOTS,
    readsChartColors: true,
    readsInterval: true,
    readsSymbol: true,
    shortName: 'SNR 撐壓 Pro',
  };

  constructor(private readonly context: SnrContext) {
    super();
  }

  override calculate(bars: DataSeries, config: IndicatorConfig): IndicatorOutput {
    const inputs: Inputs = { ...DEFAULTS, ...config.params };
    const colors = pickColors(inputs, config.chartColors?.background ?? '#ffffff');
    const values = new IndicatorValueMap();
    if (bars.length === 0) {
      return { series: [], values };
    }
    if (this.context.hasMadeUpBars()) {
      const panel = makePanel(
        ['⚠️ 已暫停', '[W.AIgo] SNR PRO'],
        [['非標準圖表', '請切換為標準 K 線', colors.resistance]],
        { colors, inputs, titleColor: colors.gold },
      );
      return { drawings: [panel], series: bars.map(() => null), values };
    }

    const last = bars.length - 1;
    const isLastClosed = this.context.isLastBarClosed(bars[last], config);
    const analysis = analyzeZones(
      bars,
      isLastClosed ? bars.length : last,
      inputs,
      config.symbol?.minTick ?? 0.01,
    );
    const closes = bars.map(({ close }) => close);
    const averages = inputs.isEmaShown
      ? AVERAGES.map(({ length }) => ({ key: `ema${length}`, line: ta.ema(closes, length) }))
      : [];

    const series = bars.map((bar, index) => {
      const signals = analysis.signals[index];
      // Alerts look at the last bar only: while it forms, it holds what the bar before it closed with.
      const told = signals ?? analysis.signals[index - 1];
      const point: IndicatorValue = {};
      for (const { key } of ALERTS) {
        point[key] = told?.has(key) ? 1 : 0;
      }
      for (const { signal, tone, unless } of inputs.isZen ? [] : MARKS) {
        const isShown = TOUCHES.has(signal) ? inputs.areTouchesMarked : inputs.areBreaksMarked;
        if (isShown && signals?.has(signal) && !unless.some((other) => signals.has(other))) {
          point[`${signal}Mark`] = BULLISH.has(signal) ? bar.low : bar.high;
          point[`${signal}Words`] = TONES.indexOf(tone);
        }
      }
      for (const { key, line } of averages) {
        point[key] = line[index];
      }
      values.set(bar.time, point);
      return point;
    });

    const scene: Scene = {
      analysis,
      close: closes[last],
      colors,
      formatPrice: (price) => price.toFixed(config.symbol?.pricePrecision ?? 2),
      inputs,
      last,
    };
    const drawings = [...drawZones(scene), ...drawGoldBands(scene)];
    if (inputs.isPanelShown && !inputs.isZen) {
      drawings.push(
        drawPanel(
          scene,
          averages.map(({ line }) => line[last] ?? 0),
        ),
      );
    }
    return { drawings, palette: listTones(colors), series, values };
  }
}

export const createSnrIndicator = (context: SnrContext): IndicatorPlugin =>
  new SnrIndicator(context);
