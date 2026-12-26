import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { fetch } from 'void/client';
import { Button } from '#components/ui/button';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '#components/ui/toggle-group';
import { fetchPositionDays, INDEX_OPTION } from '../chart/position-indicator.ts';
import type {
  DerivativesDay,
  FuturesContractDay,
  LargeTraderPosition,
  PositionDay,
  PositionKind,
} from '../market/derivatives.ts';
import { describeContract } from '../market/option-chain.ts';
import {
  FUTURES_PRODUCT_CODES,
  FUTURES_PRODUCTS,
  type FuturesProduct,
} from '../market/taiwan-futures.ts';
import { unwrap } from '../rpc/envelope.ts';
import { formatNumber, formatSigned, getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';
import type { TabProps } from './market-panel.tsx';
import { OptionChainView } from './option-chain-view.tsx';
import { PanelMessage } from './panel-message.tsx';
import { SignedBars, SmallChart, ValueLine } from './small-charts.tsx';
import { useRequest } from './use-request.ts';

type Investor = 'dealer' | 'foreign' | 'total' | 'trust';

const INVESTORS: { id: Investor; name: string }[] = [
  { id: 'foreign', name: '外資' },
  { id: 'trust', name: '投信' },
  { id: 'dealer', name: '自營商' },
  { id: 'total', name: '三大法人' },
];
const TRADER_GROUPS = [
  { isInstitutional: false, name: '前五大交易人', size: 5 },
  { isInstitutional: true, name: '前五大特定法人', size: 5 },
  { isInstitutional: false, name: '前十大交易人', size: 10 },
  { isInstitutional: true, name: '前十大特定法人', size: 10 },
];
/** The exchange counts the small contracts of the index in with the large one. */
const LARGE_TRADER_PRODUCTS: Partial<Record<FuturesProduct, string>> = { MTX: 'TX', TMF: 'TX' };
const CHART_DAYS = 60;

const fetchDerivativesDay = async (signal: AbortSignal): Promise<DerivativesDay> =>
  unwrap(await fetch('/api/get-derivatives-day', { signal }));

const formatDay = (date: string | undefined): string => date?.slice(5).replace('-', '/') ?? '';

const getNet = (day: PositionDay, investor: Investor): number =>
  investor === 'total' ? day.dealer + day.foreign + day.trust : day[investor];

function SignedCell({ value }: { value: number | null }) {
  return <TableCell className={getTone(value)}>{formatSigned(value)}</TableCell>;
}

function ContractsTable({ contracts }: { contracts: FuturesContractDay[] }) {
  return (
    <FiguresTable>
      <TableHeader>
        <TableRow>
          <TableHead>契約（{formatDay(contracts.at(0)?.date)}）</TableHead>
          <TableHead>收盤</TableHead>
          <TableHead>漲跌</TableHead>
          <TableHead>成交量</TableHead>
          <TableHead>未平倉</TableHead>
          <TableHead>增減</TableHead>
          <TableHead>盤後</TableHead>
          <TableHead>漲跌</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {contracts.map((row) => (
          <TableRow key={row.contract}>
            <TableCell>{describeContract(row.contract)}</TableCell>
            <TableCell>{formatNumber(row.close)}</TableCell>
            <SignedCell value={row.change} />
            <TableCell>{formatNumber(row.volume)}</TableCell>
            <TableCell>{formatNumber(row.openInterest)}</TableCell>
            <SignedCell value={row.openInterestChange} />
            <TableCell>{formatNumber(row.nightClose)}</TableCell>
            <SignedCell value={row.nightChange} />
          </TableRow>
        ))}
      </TableBody>
    </FiguresTable>
  );
}

/** What the institutions are net long of the futures and of the options, and how that changed. */
function PositionsTable({ name, positions }: { name: string; positions: PositionDay[] }) {
  const columns: { kind: PositionKind; title: string }[] = [
    { kind: 'future', title: name },
    { kind: 'call', title: '台指買權' },
    { kind: 'put', title: '台指賣權' },
  ];
  const newest = columns.map(({ kind }) => ({
    days: positions.filter((day) => day.kind === kind).slice(-2),
    kind,
  }));

  return (
    <FiguresTable>
      <TableHeader>
        <TableRow>
          <TableHead>淨未平倉（{formatDay(newest[0].days.at(-1)?.date)}）</TableHead>
          {columns.flatMap(({ kind, title }) => [
            <TableHead key={kind}>{title}</TableHead>,
            <TableHead key={`${kind}-change`}>增減</TableHead>,
          ])}
        </TableRow>
      </TableHeader>
      <TableBody>
        {INVESTORS.map((investor) => (
          <TableRow key={investor.id}>
            <TableCell>{investor.name}</TableCell>
            {newest.flatMap(({ days, kind }) => {
              const nets = days.map((day) => getNet(day, investor.id));
              return [
                <SignedCell key={kind} value={nets.at(-1) ?? null} />,
                <SignedCell
                  key={`${kind}-change`}
                  value={nets.length > 1 ? nets[1] - nets[0] : null}
                />,
              ];
            })}
          </TableRow>
        ))}
      </TableBody>
    </FiguresTable>
  );
}

function LargeTradersTable({ positions }: { positions: LargeTraderPosition[] }) {
  const months = positions.map(({ contract }) => contract).filter((id) => /^\d+$/.test(id));
  const near = months.toSorted().at(0);
  const spans = [
    { contract: near, title: '近月' },
    { contract: 'all', title: '全部月份' },
  ];

  return (
    <FiguresTable>
      <TableHeader>
        <TableRow>
          <TableHead>大額交易人（{formatDay(positions.at(0)?.date)}）</TableHead>
          {spans.flatMap(({ title }) =>
            ['買方', '賣方', '淨額'].map((side) => (
              <TableHead key={`${title}${side}`}>
                {title}
                {side}
              </TableHead>
            )),
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {TRADER_GROUPS.map(({ isInstitutional, name, size }) => (
          <TableRow key={name}>
            <TableCell>{name}</TableCell>
            {spans.flatMap(({ contract, title }) => {
              const row = positions.find(
                (item) => item.contract === contract && item.isInstitutional === isInstitutional,
              );
              const long = size === 5 ? row?.top5Long : row?.top10Long;
              const short = size === 5 ? row?.top5Short : row?.top10Short;
              const net = long === undefined || short === undefined ? null : long - short;
              return [
                <TableCell key={`${title}long`}>{formatNumber(long)}</TableCell>,
                <TableCell key={`${title}short`}>{formatNumber(short)}</TableCell>,
                <SignedCell key={`${title}net`} value={net} />,
              ];
            })}
          </TableRow>
        ))}
      </TableBody>
    </FiguresTable>
  );
}

/** Taiwan's index futures and options: the contracts, who holds them, and the option chain. */
export function DerivativesPanel({ onIndicatorAdd, onSymbolOpen, theme }: TabProps) {
  const [product, setProduct] = useState<FuturesProduct>('TX');
  const { data: day, error, isLoading } = useRequest('derivatives-day', fetchDerivativesDay);
  const { data: futures } = useRequest(product, (signal) => fetchPositionDays(product, signal));
  const { data: options } = useRequest(INDEX_OPTION, (signal) =>
    fetchPositionDays(INDEX_OPTION, signal),
  );

  if (isLoading) {
    return <PanelMessage title="正在讀取期權資料" />;
  }
  if (error || !day) {
    return <PanelMessage title="期權資料讀取失敗">關掉面板再打開，會重新抓一次。</PanelMessage>;
  }
  if (day.contracts.length === 0) {
    return (
      <PanelMessage title={day.isLimited ? 'FinMind 已達額度上限，請稍後再試' : '期權資料抓取失敗'}>
        關掉面板再打開，會重新抓一次。
      </PanelMessage>
    );
  }

  const { name, symbol } = FUTURES_PRODUCTS[product];
  const largeTraderProduct = LARGE_TRADER_PRODUCTS[product] ?? product;
  const contracts = day.contracts.filter((row) => row.product === product);
  const newestDate = contracts.at(0)?.date.replaceAll('-', '/');
  const isLimited = day.isLimited || futures?.isLimited || options?.isLimited;
  const shown = futures?.rows.slice(-CHART_DAYS) ?? [];
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-4 px-3 pt-2">
      <div className="grid auto-rows-max gap-3 overflow-y-auto pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            aria-label="商品"
            onValueChange={([picked]) => {
              if (picked) {
                setProduct(picked as FuturesProduct);
              }
            }}
            size="sm"
            value={[product]}
            variant="outline"
          >
            {FUTURES_PRODUCT_CODES.map((code) => (
              <ToggleGroupItem key={code} value={code}>
                {FUTURES_PRODUCTS[code].name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button onClick={() => onSymbolOpen(`${symbol}1!`)} size="xs" variant="outline">
            近月 K 線
          </Button>
          <Button
            onClick={() => onIndicatorAdd('institution-positions', { product: name })}
            size="xs"
            variant="outline"
          >
            <PlusIcon data-icon="inline-start" />
            法人淨未平倉副圖
          </Button>
          <span className="text-xs text-muted-foreground">
            {isLimited ? 'FinMind 已達額度上限，先顯示已存的資料。' : ''}
            {newestDate ? `資料到 ${newestDate}` : `還沒有${name}的資料`}
          </span>
        </div>
        <ContractsTable contracts={contracts} />
        <PositionsTable
          name={name}
          positions={[...(futures?.rows ?? []), ...(options?.rows ?? [])]}
        />
        <LargeTradersTable
          positions={day.largeTraders.filter((row) => row.product === largeTraderProduct)}
        />
        <div className="grid grid-cols-2 gap-3">
          {INVESTORS.filter(({ id }) => id !== 'total').map((investor) => (
            <SmallChart key={investor.id} title={`${investor.name}${name}淨未平倉（口）`}>
              <SignedBars
                name="淨未平倉"
                points={shown.map((item) => ({
                  date: item.date,
                  value: getNet(item, investor.id),
                }))}
                theme={theme}
              />
            </SmallChart>
          ))}
          <SmallChart title="台指選擇權未平倉 P/C 比（%）">
            <ValueLine
              points={day.ratios.map(({ callOpenInterest, date, putOpenInterest }) => ({
                date,
                value: (putOpenInterest / callOpenInterest) * 100,
              }))}
              theme={theme}
            />
          </SmallChart>
        </div>
      </div>
      <OptionChainView />
    </div>
  );
}
