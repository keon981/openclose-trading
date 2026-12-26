import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { fetch } from 'void/client';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import {
  describeContract,
  findCrowdedStrike,
  getImpliedPrice,
  type OptionChain,
  type OptionQuote,
} from '../market/option-chain.ts';
import { unwrap } from '../rpc/envelope.ts';
import { formatAmount, formatNumber, formatSigned, getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';
import { PanelMessage } from './panel-message.tsx';
import { useRequest } from './use-request.ts';

type Side = 'call' | 'put';

interface SideCellsProps {
  isInTheMoney: boolean;
  /** The most open interest of any option in the chain, which fills its cell. */
  mostOpenInterest: number;
  quote: OptionQuote | null;
  side: Side;
}

const BAR_COLOR = 'color-mix(in oklab, var(--muted-foreground) 40%, transparent)';
/** From the strike outwards. */
const COLUMNS = ['收盤', '賣價', '買價', 'Delta', '成交量', '增減', '未平倉'];

const fetchOptionChain = async (
  contract: string,
  signal: AbortSignal,
): Promise<OptionChain | null> =>
  unwrap(await fetch('/api/get-option-chain', { query: contract ? { contract } : {}, signal }));

const formatDay = (date: string): string => date.slice(5).replace('-', '/');

const describeExpiry = (expiresOn: string | null): string =>
  expiresOn ? `（${formatDay(expiresOn)} 到期）` : '';

/** Calls read from the outside in, puts from the inside out. */
const arrange = <Item,>(items: Item[], side: Side): Item[] =>
  side === 'call' ? items.toReversed() : items;

/** A bar behind the figure, growing away from the strike. */
const getBar = (share: number, side: Side): CSSProperties => ({
  backgroundImage: `linear-gradient(to ${side === 'call' ? 'left' : 'right'}, ${BAR_COLOR} ${share * 100}%, transparent 0)`,
});

function SideCells({ isInTheMoney, mostOpenInterest, quote, side }: SideCellsProps) {
  const cells = [
    { id: 'close', text: formatNumber(quote?.close) },
    { id: 'ask', text: formatNumber(quote?.ask) },
    { id: 'bid', text: formatNumber(quote?.bid) },
    { id: 'delta', text: formatAmount(quote?.delta ?? null) },
    { id: 'volume', text: formatNumber(quote?.volume) },
    {
      id: 'change',
      text: formatSigned(quote?.openInterestChange),
      tone: getTone(quote?.openInterestChange),
    },
    {
      bar: getBar((quote?.openInterest ?? 0) / mostOpenInterest, side),
      id: 'openInterest',
      text: formatNumber(quote?.openInterest),
    },
  ];
  return arrange(cells, side).map(({ bar, id, text, tone = '' }) => (
    <TableCell
      className={`text-right ${isInTheMoney ? 'bg-muted/40' : ''} ${tone}`}
      key={id}
      style={bar}
    >
      {text}
    </TableCell>
  ));
}

function ChainTable({ chain, price }: { chain: OptionChain; price: number | null }) {
  const nearestRow = useRef<HTMLTableRowElement>(null);
  const { strikes } = chain;
  const mostOpenInterest = Math.max(
    1,
    ...strikes.flatMap(({ call, put }) => [call?.openInterest ?? 0, put?.openInterest ?? 0]),
  );
  const getDistance = (strike: number): number => (price === null ? 0 : Math.abs(strike - price));
  const nearest = strikes.reduce<number | null>(
    (best, { strike }) =>
      best === null || getDistance(strike) < getDistance(best) ? strike : best,
    null,
  );

  useEffect(() => {
    nearestRow.current?.scrollIntoView({ block: 'center' });
  }, [chain]);

  return (
    <FiguresTable className="min-h-0 flex-1">
      <TableHeader>
        <TableRow className="border-b-0!">
          <TableHead className="text-center" colSpan={COLUMNS.length}>
            買權
          </TableHead>
          <TableHead />
          <TableHead colSpan={COLUMNS.length}>
            <div className="text-center">賣權</div>
          </TableHead>
        </TableRow>
        <TableRow>
          {arrange(COLUMNS, 'call').map((column) => (
            <TableHead className="text-right" key={column}>
              {column}
            </TableHead>
          ))}
          <TableHead>履約價</TableHead>
          {COLUMNS.map((column) => (
            <TableHead key={column}>{column}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {strikes.map(({ call, put, strike }) => (
          <TableRow
            data-state={strike === nearest ? 'selected' : undefined}
            key={strike}
            ref={strike === nearest ? nearestRow : undefined}
          >
            <SideCells
              isInTheMoney={price !== null && strike < price}
              mostOpenInterest={mostOpenInterest}
              quote={call}
              side="call"
            />
            <TableCell className="font-medium">{formatNumber(strike)}</TableCell>
            <SideCells
              isInTheMoney={price !== null && strike > price}
              mostOpenInterest={mostOpenInterest}
              quote={put}
              side="put"
            />
          </TableRow>
        ))}
      </TableBody>
    </FiguresTable>
  );
}

/** Every strike of an option contract, its calls on the left and its puts on the right. */
export function OptionChainView() {
  const [picked, setPicked] = useState('');
  const { data: chain, isLoading } = useRequest(picked, (signal) =>
    fetchOptionChain(picked, signal),
  );
  if (isLoading) {
    return null;
  }
  if (!chain) {
    return <PanelMessage title="選擇權資料抓取失敗">關掉面板再打開，會重新抓一次。</PanelMessage>;
  }

  const price = getImpliedPrice(chain.strikes);
  const call = findCrowdedStrike(chain.strikes, 'call');
  const put = findCrowdedStrike(chain.strikes, 'put');
  const contracts = chain.contracts.map(({ contract, expiresOn }) => ({
    label: `${describeContract(contract)}${describeExpiry(expiresOn)}`,
    value: contract,
  }));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Select
          items={contracts}
          onValueChange={(contract) => setPicked(contract ?? '')}
          value={chain.contract}
        >
          <SelectTrigger aria-label="選擇權契約" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {contracts.map(({ label, value }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <span>
          資料到 {formatDay(chain.date)}，
          {chain.comparedTo
            ? `未平倉增減是和 ${formatDay(chain.comparedTo)} 比`
            : '還沒有更早的資料可以比未平倉增減'}
        </span>
        <span>隱含指數 {formatNumber(price)}</span>
        <span>
          買權最大未平倉 {formatNumber(call?.strike)}（{formatNumber(call?.openInterest)} 口）
        </span>
        <span>
          賣權最大未平倉 {formatNumber(put?.strike)}（{formatNumber(put?.openInterest)} 口）
        </span>
      </div>
      <ChainTable chain={chain} price={price} />
    </div>
  );
}
