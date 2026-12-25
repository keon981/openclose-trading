import {
  barIndexToX,
  priceToY,
  type OHLCBar,
  type Theme,
  type ViewportState,
} from '@tradecanvas/chart';

/** An order on the chart, drawn as TradingView draws a strategy's. */
export interface OrderMark {
  bar: number;
  /** A sign past the words. */
  bubble?: { color: string; text: string };
  high: number;
  isBuy: boolean;
  isEntry: boolean;
  low: number;
  note: string;
  price: number;
  quantity: number;
  /** The bars by it that an indicator has written at, on its side. It starts past those words. */
  written?: Pick<OHLCBar, 'high' | 'low'>[];
}

const BUY_COLOR = '#2962ff';
const SELL_COLOR = '#ff1744';
const EXIT_COLOR = '#d500f9';
const ARROW_LENGTH = 14;
const ARROW_HEAD = 4;
const BUBBLE = { height: 22, radius: 2, size: 13, tip: 6, width: 30 };
const GAP = 4;
const LINE_HEIGHT = 1.25;
/** From a bar to the words of the chart's own markers: a marker at its largest and its gaps. */
const MARKER_ROOM = 14;
/** With less room than this for each order in view, their words would run into each other. */
const ROOM_FOR_WORDS = 48;

const SMALL_QUANTITY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const QUANTITY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export const formatQuantity = (quantity: number): string =>
  (quantity < 1 ? SMALL_QUANTITY : QUANTITY).format(quantity);

const pickColor = ({ isBuy, isEntry }: OrderMark): string => {
  if (!isEntry) {
    return EXIT_COLOR;
  }
  return isBuy ? BUY_COLOR : SELL_COLOR;
};

/** A small triangle at the price of the order: before the bar for a buy, after it for a sale. */
const drawFill = (ctx: CanvasRenderingContext2D, x: number, y: number, isBuy: boolean): void => {
  const back = isBuy ? x - 6 : x + 6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(back, y - 4);
  ctx.lineTo(back, y + 4);
  ctx.closePath();
  ctx.fill();
};

/** An arrow with its tip at `y`, its shaft going `away` from the bar. An exit's stops at a line. */
const drawArrow = (
  ctx: CanvasRenderingContext2D,
  { away, isEntry, x, y }: { away: 1 | -1; isEntry: boolean; x: number; y: number },
): void => {
  ctx.beginPath();
  ctx.moveTo(x, y + away * ARROW_LENGTH);
  ctx.lineTo(x, y);
  ctx.moveTo(x - ARROW_HEAD, y + away * ARROW_HEAD);
  ctx.lineTo(x, y);
  ctx.lineTo(x + ARROW_HEAD, y + away * ARROW_HEAD);
  if (!isEntry) {
    ctx.moveTo(x - ARROW_HEAD - 1, y);
    ctx.lineTo(x + ARROW_HEAD + 1, y);
  }
  ctx.lineWidth = 2;
  ctx.stroke();
};

const drawBubble = (
  ctx: CanvasRenderingContext2D,
  { away, color, text, x, y }: { away: 1 | -1; color: string; text: string; x: number; y: number },
  { font }: Theme,
): void => {
  const { height, radius, size, tip, width } = BUBBLE;
  const near = y + away * tip;
  ctx.beginPath();
  ctx.roundRect(x - width / 2, Math.min(near, near + away * height), width, height, radius);
  ctx.moveTo(x, y);
  ctx.lineTo(x + tip, near + away);
  ctx.lineTo(x - tip, near + away);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.font = `${size}px ${font.family}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, x, near + (away * height) / 2);
};

/** Draws the orders in view: below the bar for a buy, above it for a sale, one past another. */
export const drawOrderMarks = (
  ctx: CanvasRenderingContext2D,
  marks: OrderMark[],
  viewport: ViewportState,
  theme: Theme,
): void => {
  const { chartRect, invertScale, visibleRange } = viewport;
  const shown = marks.filter(
    ({ bar }) => bar >= Math.floor(visibleRange.from) && bar <= Math.ceil(visibleRange.to),
  );
  const hasRoomForWords = shown.length * ROOM_FOR_WORDS <= chartRect.width;
  const lineHeight = theme.font.sizeSmall * LINE_HEIGHT;
  /** Where the next mark of a bar's side starts. */
  const ends = new Map<string, number>();

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const mark of shown) {
    const { bar, bubble, isBuy, isEntry, note, price, quantity, written = [] } = mark;
    const away = isBuy === Boolean(invertScale) ? -1 : 1;
    const place = `${bar}:${isBuy}`;
    const x = barIndexToX(bar, viewport);
    const getReach = ({ high, low }: Pick<OHLCBar, 'high' | 'low'>): number =>
      away * priceToY(isBuy ? low : high, viewport);
    const start = Math.max(
      getReach(mark),
      ...written.map((neighbor) => getReach(neighbor) + MARKER_ROOM + lineHeight),
    );
    let y = ends.get(place) ?? away * (start + GAP);

    ctx.fillStyle = pickColor(mark);
    ctx.strokeStyle = pickColor(mark);
    drawFill(ctx, x, priceToY(price, viewport), isBuy);
    drawArrow(ctx, { away, isEntry, x, y });
    y += away * (ARROW_LENGTH + GAP);

    if (hasRoomForWords) {
      ctx.font = `${theme.font.sizeSmall}px ${theme.font.family}`;
      ctx.fillStyle = theme.text;
      ctx.strokeStyle = theme.background;
      ctx.lineWidth = 3;
      for (const line of [note, `${isBuy ? '+' : '-'}${formatQuantity(quantity)}`]) {
        const middle = y + (away * lineHeight) / 2;
        ctx.strokeText(line, x, middle);
        ctx.fillText(line, x, middle);
        y += away * lineHeight;
      }
    }
    if (bubble) {
      drawBubble(ctx, { away, ...bubble, x, y }, theme);
      y += away * (BUBBLE.height + BUBBLE.tip);
    }
    ends.set(place, y + away * GAP);
  }
  ctx.restore();
};
