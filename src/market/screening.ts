export type MetricGroup = 'chips' | 'fundamental' | 'performance' | 'price' | 'technical';

export interface MetricDefinition {
  /** Named outcomes to pick one of, in place of a range. */
  choices?: { label: string; value: number }[];
  group: MetricGroup;
  /** Shown with a sign, in the colours of a rise and a fall. */
  isSigned?: boolean;
  label: string;
  unit?: string;
}

const CROSSES = [
  { label: '黃金交叉', value: 1 },
  { label: '死亡交叉', value: -1 },
];

export const METRIC_GROUPS: Record<MetricGroup, string> = {
  price: '行情',
  performance: '表現',
  technical: '技術',
  chips: '籌碼',
  fundamental: '基本面',
};

/** What stocks can be picked by, in the order it is listed. */
export const METRICS = {
  close: { group: 'price', label: '收盤價' },
  change: { group: 'price', isSigned: true, label: '漲跌幅', unit: '%' },
  volume: { group: 'price', label: '成交量', unit: '張' },
  volumeRatio: { group: 'price', label: '相對成交量', unit: '倍' },
  turnover: { group: 'price', label: '成交金額', unit: '億' },

  change5: { group: 'performance', isSigned: true, label: '5 日漲跌幅', unit: '%' },
  change20: { group: 'performance', isSigned: true, label: '20 日漲跌幅', unit: '%' },
  change60: { group: 'performance', isSigned: true, label: '60 日漲跌幅', unit: '%' },
  change240: { group: 'performance', isSigned: true, label: '240 日漲跌幅', unit: '%' },
  newHigh: { group: 'performance', label: '創新高', unit: '日' },
  newLow: { group: 'performance', label: '創新低', unit: '日' },
  toHigh: { group: 'performance', isSigned: true, label: '距一年高點', unit: '%' },
  toLow: { group: 'performance', isSigned: true, label: '距一年低點', unit: '%' },
  atr: { group: 'performance', label: '平均振幅 ATR', unit: '%' },

  averages: {
    choices: [
      { label: '多頭排列', value: 1 },
      { label: '空頭排列', value: -1 },
    ],
    group: 'technical',
    label: '均線排列',
  },
  averagesCross: { choices: CROSSES, group: 'technical', label: '5 日線穿越 20 日線' },
  bias5: { group: 'technical', isSigned: true, label: '5 日線乖離', unit: '%' },
  bias20: { group: 'technical', isSigned: true, label: '20 日線乖離', unit: '%' },
  bias60: { group: 'technical', isSigned: true, label: '60 日線乖離', unit: '%' },
  bias240: { group: 'technical', isSigned: true, label: '240 日線乖離', unit: '%' },
  k: { group: 'technical', label: 'KD 的 K' },
  d: { group: 'technical', label: 'KD 的 D' },
  kdCross: { choices: CROSSES, group: 'technical', label: 'KD 交叉' },
  rsi: { group: 'technical', label: 'RSI(14)' },
  macdCross: { choices: CROSSES, group: 'technical', label: 'MACD 交叉' },
  bollinger: { group: 'technical', label: '布林通道位置', unit: '%' },

  foreign: { group: 'chips', isSigned: true, label: '外資買賣超', unit: '張' },
  foreign5: { group: 'chips', isSigned: true, label: '外資 5 日', unit: '張' },
  foreign20: { group: 'chips', isSigned: true, label: '外資 20 日', unit: '張' },
  foreignStreak: { group: 'chips', isSigned: true, label: '外資連買賣', unit: '日' },
  trust: { group: 'chips', isSigned: true, label: '投信買賣超', unit: '張' },
  trust5: { group: 'chips', isSigned: true, label: '投信 5 日', unit: '張' },
  trust20: { group: 'chips', isSigned: true, label: '投信 20 日', unit: '張' },
  trustStreak: { group: 'chips', isSigned: true, label: '投信連買賣', unit: '日' },
  dealer: { group: 'chips', isSigned: true, label: '自營商買賣超', unit: '張' },
  dealer5: { group: 'chips', isSigned: true, label: '自營商 5 日', unit: '張' },
  marginChange5: { group: 'chips', isSigned: true, label: '融資 5 日增減', unit: '%' },
  shortRatio: { group: 'chips', label: '券資比', unit: '%' },
  bigHolders: { group: 'chips', label: '千張大戶持股', unit: '%' },
  bigHoldersChange: { group: 'chips', isSigned: true, label: '大戶週增減', unit: '%' },

  peRatio: { group: 'fundamental', label: '本益比', unit: '倍' },
  pbRatio: { group: 'fundamental', label: '股價淨值比', unit: '倍' },
  dividendYield: { group: 'fundamental', label: '殖利率', unit: '%' },
  revenueMonth: { group: 'fundamental', isSigned: true, label: '營收月增', unit: '%' },
  revenueYear: { group: 'fundamental', isSigned: true, label: '營收年增', unit: '%' },
  revenueCumulative: { group: 'fundamental', isSigned: true, label: '累計營收年增', unit: '%' },
} satisfies Record<string, MetricDefinition>;

export type MetricId = keyof typeof METRICS;

/** Null where there is nothing to work it out from. */
export type StockMetrics = Record<MetricId, number | null>;

export interface ScreenRow {
  industry: string;
  metrics: StockMetrics;
  name: string;
  symbol: string;
}

/** A metric within a range, either end of which may be open. */
export interface ScreenRange {
  max: number | null;
  metric: MetricId;
  min: number | null;
}

export interface ScreenConditions {
  /** Null for every industry. */
  industry: string | null;
  ranges: ScreenRange[];
}

export interface Screen {
  conditions: ScreenConditions;
  id: string;
  name: string;
}

export interface ScreenOrder {
  isDescending: boolean;
  metric: MetricId;
}

export const METRIC_IDS = Object.keys(METRICS) as MetricId[];

export const getMetric = (id: MetricId): MetricDefinition => METRICS[id];

/** Counts have no decimals. */
export const isCount = ({ unit }: MetricDefinition): boolean => unit === '張' || unit === '日';

/** A condition in words, as `本益比 ≤ 15 倍`; the name of the metric alone while it has no range. */
export const describeRange = ({ max, metric, min }: ScreenRange): string => {
  const { choices, label, unit = '' } = getMetric(metric);
  if (min === null && max === null) {
    return label;
  }
  const choice = choices?.find(({ value }) => value === min);
  if (choice) {
    return `${label}：${choice.label}`;
  }
  const ending = unit === '%' || !unit ? unit : ` ${unit}`;
  if (min !== null && max !== null) {
    return `${label} ${min} 至 ${max}${ending}`;
  }
  return min === null ? `${label} ≤ ${max}${ending}` : `${label} ≥ ${min}${ending}`;
};

const isWithin = (value: number | null, { max, min }: ScreenRange): boolean =>
  (min === null && max === null) ||
  (value !== null && (min === null || value >= min) && (max === null || value <= max));

/** The stocks that meet every condition. A stock without the figure a condition asks for is out. */
export const pickStocks = (
  rows: ScreenRow[],
  { industry, ranges }: ScreenConditions,
): ScreenRow[] =>
  rows.filter(
    (row) =>
      (industry === null || row.industry === industry) &&
      ranges.every((range) => isWithin(row.metrics[range.metric], range)),
  );

/** Orders by a metric. Stocks without it come last either way. */
export const sortStocks = (rows: ScreenRow[], { isDescending, metric }: ScreenOrder): ScreenRow[] =>
  rows.toSorted((left, right) => {
    const a = left.metrics[metric];
    const b = right.metrics[metric];
    if (a === null || b === null) {
      return Number(a === null) - Number(b === null);
    }
    return isDescending ? b - a : a - b;
  });
