import type { Bar } from './types.ts';

export type Side = 'long' | 'short';

export interface Position {
  entryPrice: number;
  quantity: number;
  side: Side;
}

interface MarketOrder {
  /** What the order is called on the chart and in the list of trades. */
  note: string;
  side: Side;
}

interface ProtectiveOrder {
  note: string;
  price: number;
}

/** What a strategy asks for at the close of a bar. */
export interface Decision {
  /** Opens a position, turning round one on the other side. One on the same side stays as it is. */
  enter?: MarketOrder;
  /** Closes the position if it is on this side. */
  exit?: MarketOrder;
  /** Closes the open position at a loss. It stands for the next bar only. */
  stopLoss?: ProtectiveOrder;
  /** Closes the open position at a profit. It stands for the next bar only. */
  takeProfit?: ProtectiveOrder;
}

export type Strategy = (index: number, position: Position | null) => Decision | undefined;

export interface AccountRules {
  capital: number;
  /** Paid on every order, in percent of its value. */
  feePercent: number;
  /** What a market or a stop order at a price loses on it. */
  getSlippage: (price: number) => number;
  /** Whether purchases are taxed as sales are. */
  isBuyTaxed?: boolean;
  /** What a move of one in price is worth for one unit. */
  pointValue: number;
  /** What an entry is for: percent of the capital, money, percent of the account by then, or units. */
  size: { amount: number; unit: 'capital' | 'cash' | 'percent' | 'units' };
  /** Paid on every sale besides the fee, in percent of its value. */
  taxPercent: number;
}

/** An order as it was filled. One that turns a position round closes and opens in one. */
export interface Order {
  bar: number;
  isBuy: boolean;
  isEntry: boolean;
  note: string;
  price: number;
  quantity: number;
}

interface Leg {
  bar: number;
  note: string;
  price: number;
  time: number;
}

export interface Trade {
  costs: number;
  /** The most it was behind while it was open, costs aside. */
  drawdown: number;
  entry: Leg;
  /** Null while it is open: its profit is then as of the last close. */
  exit: Leg | null;
  /** After costs. */
  profit: number;
  /** Of what it was entered for. */
  profitPercent: number;
  quantity: number;
  /** The most it was ahead while it was open, costs aside. */
  runUp: number;
  side: Side;
}

export interface EquityPoint {
  equity: number;
  time: number;
}

export interface Backtest {
  /** The account at the close of each bar. */
  equity: EquityPoint[];
  maxDrawdown: number;
  /** Of the most the account had been worth by then. */
  maxDrawdownPercent: number;
  orders: Order[];
  /** One after another. Only the last may still be open. */
  trades: Trade[];
}

interface Waiting {
  decision: Decision;
  quantity: number;
  /** The trade that was open at the time, which the protective orders are for. */
  trade: Trade | null;
}

const RUIN_NOTE = '資金歸零';

const getSign = (side: Side): 1 | -1 => (side === 'long' ? 1 : -1);

/** The way the price is taken to have gone within a bar: from the open to its nearer end first. */
const getPath = ({ close, high, low, open }: Bar): number[] =>
  high - open < open - low ? [open, high, low, close] : [open, low, high, close];

/** Where on the path a protective order is first met. One the price opens past is filled there. */
const findProtectiveFill = (
  path: number[],
  side: Side,
  { stopLoss, takeProfit }: Decision,
): { isStop: boolean; note: string; price: number; step: number } | null => {
  const sign = getSign(side);
  for (const [step, price] of path.entries()) {
    const isOpening = step === 0;
    if (stopLoss && (price - stopLoss.price) * sign <= 0) {
      return { isStop: true, note: stopLoss.note, price: isOpening ? price : stopLoss.price, step };
    }
    if (takeProfit && (price - takeProfit.price) * sign >= 0) {
      const { note } = takeProfit;
      return { isStop: false, note, price: isOpening ? price : takeProfit.price, step };
    }
  }
  return null;
};

/** Fills orders and keeps the account, as TradingView's broker emulator does. */
class Broker {
  readonly equity: EquityPoint[] = [];
  readonly orders: Order[] = [];
  readonly trades: Trade[] = [];
  maxDrawdown = 0;
  maxDrawdownPercent = 0;
  open: Trade | null = null;
  private readonly rules: AccountRules;
  /** The account with the closed trades in it. */
  private account: number;
  private peak: number;

  constructor(rules: AccountRules) {
    this.rules = rules;
    this.account = rules.capital;
    this.peak = rules.capital;
  }

  /** What the account is worth with the open trade at `price`. */
  getWorth(price: number): number {
    return this.account + (this.open ? this.getMove(this.open, price) - this.open.costs : 0);
  }

  /** How much an entry decided on at `price` is for. */
  getEntryQuantity(price: number): number {
    const { capital, pointValue, size } = this.rules;
    const worth = this.getWorth(price);
    if (worth <= 0 || price <= 0) {
      return 0;
    }
    switch (size.unit) {
      case 'capital':
        return ((capital / 100) * size.amount) / (price * pointValue);
      case 'cash':
        return size.amount / (price * pointValue);
      case 'percent':
        return ((worth / 100) * size.amount) / (price * pointValue);
      case 'units':
        return size.amount;
    }
  }

  fillMarketOrders({ decision: { enter, exit }, quantity }: Waiting, leg: Omit<Leg, 'note'>): void {
    const slippage = this.rules.getSlippage(leg.price);
    const fill = (isBuy: boolean, note: string): Leg => ({
      ...leg,
      note,
      price: leg.price + (isBuy ? slippage : -slippage),
    });
    const heldSide = this.open?.side;
    if (exit && heldSide === exit.side && this.open) {
      const isBuy = exit.side === 'short';
      const closing = fill(isBuy, exit.note);
      this.record(closing, { isBuy, isEntry: false, quantity: this.open.quantity });
      this.close(this.open, closing);
    }
    if (enter && heldSide !== enter.side && quantity > 0) {
      const isBuy = enter.side === 'long';
      const opening = fill(isBuy, enter.note);
      const turned = this.open?.quantity ?? 0;
      if (this.open) {
        this.close(this.open, opening);
      }
      // The trade just closed may have used up the account.
      const isEntry = this.account > 0 && opening.price > 0;
      if (isEntry || turned > 0) {
        this.record(opening, { isBuy, isEntry, quantity: (isEntry ? quantity : 0) + turned });
      }
      if (isEntry) {
        this.enter(opening, quantity, enter.side);
      }
    }
  }

  fillProtectiveOrders(
    trade: Trade,
    { stopLoss, takeProfit }: Decision,
    path: number[],
    leg: Omit<Leg, 'note' | 'price'>,
  ): void {
    const ruin = this.getRuin(trade);
    const isStoppedFirst = stopLoss && (stopLoss.price - ruin.price) * getSign(trade.side) > 0;
    const fill = findProtectiveFill(path, trade.side, {
      stopLoss: isStoppedFirst ? stopLoss : ruin,
      takeProfit,
    });
    if (!fill) {
      return;
    }
    const slippage = fill.isStop ? this.rules.getSlippage(fill.price) * getSign(trade.side) : 0;
    const closing = { ...leg, note: fill.note, price: fill.price - slippage };
    this.pass(trade, path.slice(0, fill.step));
    const { quantity, side } = trade;
    this.record(closing, { isBuy: side === 'short', isEntry: false, quantity });
    this.close(trade, closing);
  }

  /** Takes the prices a trade went through into its extremes and the account's drawdown. */
  pass(trade: Trade, prices: number[]): void {
    for (const price of prices) {
      const move = this.getMove(trade, price);
      trade.runUp = Math.max(trade.runUp, move);
      trade.drawdown = Math.max(trade.drawdown, -move);
      this.measureDrawdown(move);
    }
  }

  setProfit(trade: Trade, price: number): void {
    const value = trade.entry.price * trade.quantity * this.rules.pointValue;
    trade.profit = this.getMove(trade, price) - trade.costs;
    trade.profitPercent = (trade.profit / value) * 100;
  }

  private enter(entry: Leg, quantity: number, side: Side): void {
    this.open = {
      costs: this.getCosts(entry.price, quantity, side === 'long'),
      drawdown: 0,
      entry,
      exit: null,
      profit: 0,
      profitPercent: 0,
      quantity,
      runUp: 0,
      side,
    };
    this.trades.push(this.open);
  }

  private close(trade: Trade, exit: Leg): void {
    this.pass(trade, [exit.price]);
    trade.costs += this.getCosts(exit.price, trade.quantity, trade.side === 'short');
    trade.exit = exit;
    this.setProfit(trade, exit.price);
    this.account += trade.profit;
    this.peak = Math.max(this.peak, this.account);
    this.measureDrawdown(0);
    this.open = null;
  }

  private record(
    { bar, note, price }: Leg,
    order: Pick<Order, 'isBuy' | 'isEntry' | 'quantity'>,
  ): void {
    this.orders.push({ bar, note, price, ...order });
  }

  /** Where a trade has used up the account, and is closed whatever the strategy says. */
  private getRuin({ costs, entry, quantity, side }: Trade): ProtectiveOrder {
    const room = (this.account - costs) / (quantity * this.rules.pointValue);
    const rate = this.getCosts(1, 1, side === 'short') / this.rules.pointValue;
    const sign = getSign(side);
    return { note: RUIN_NOTE, price: (entry.price - room * sign) / (1 - rate * sign) };
  }

  private getMove({ entry, quantity, side }: Trade, price: number): number {
    return (price - entry.price) * getSign(side) * quantity * this.rules.pointValue;
  }

  private getCosts(price: number, quantity: number, isBuy: boolean): number {
    const { feePercent, isBuyTaxed, pointValue, taxPercent } = this.rules;
    const percent = feePercent + (isBuy && !isBuyTaxed ? 0 : taxPercent);
    return (price * quantity * pointValue * percent) / 100;
  }

  private measureDrawdown(move: number): void {
    const drawdown = this.peak - this.account - move;
    this.maxDrawdown = Math.max(this.maxDrawdown, drawdown);
    this.maxDrawdownPercent = Math.max(this.maxDrawdownPercent, (drawdown / this.peak) * 100);
  }
}

/**
 * Trades a strategy bar by bar, by TradingView's rules: it decides at each close, market orders are
 * filled at the next open, and protective orders where the price meets them on the bars after.
 */
export const runBacktest = (
  bars: readonly Bar[],
  strategy: Strategy,
  rules: AccountRules,
): Backtest => {
  const broker = new Broker(rules);
  let waiting: Waiting | null = null;

  for (const [index, bar] of bars.entries()) {
    const { close, open, time } = bar;
    const path = getPath(bar);
    if (waiting) {
      broker.fillMarketOrders(waiting, { bar: index, price: open, time });
    }
    if (broker.open) {
      const decision = waiting?.trade === broker.open ? waiting.decision : {};
      broker.fillProtectiveOrders(broker.open, decision, path, { bar: index, time });
    }
    const trade: Trade | null = broker.open;
    if (trade) {
      broker.pass(trade, path);
    }
    broker.equity.push({ equity: broker.getWorth(close), time });

    const decision = strategy(
      index,
      trade && { entryPrice: trade.entry.price, quantity: trade.quantity, side: trade.side },
    );
    waiting = decision ? { decision, quantity: broker.getEntryQuantity(close), trade } : null;
  }

  const last = bars.at(-1);
  if (broker.open && last) {
    broker.setProfit(broker.open, last.close);
  }
  const { equity, maxDrawdown, maxDrawdownPercent, orders, trades } = broker;
  return { equity, maxDrawdown, maxDrawdownPercent, orders, trades };
};
