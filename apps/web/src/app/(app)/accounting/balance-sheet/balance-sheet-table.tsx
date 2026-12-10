import type { BalanceSheetResponse, BalanceSheetRow } from '@medicore/shared-types';
import { Card, CardContent } from '@medicore/ui';
import { roundMoney, wholeAmount } from '@/lib/whole-amount';

const FIXED_ASSET_CODES = ['1500'];
const LONG_TERM_LIABILITY_CODES = ['2300'];

type Group = { title: string; rows: { key: string; name: string; amount: number }[]; subtotalLabel: string };

const sum = (rows: { amount: number }[]) => roundMoney(rows.reduce((n, r) => n + r.amount, 0));
const toRows = (rows: BalanceSheetRow[]) => rows.map((r) => ({ key: r.accountId, name: r.accountName, amount: r.amount }));

/** The rows under their heading: Current / Fixed assets, Current / Long-term liabilities, Equity. Empty groups are left out. */
export function balanceSheetSides(b: BalanceSheetResponse) {
  const split = (rows: BalanceSheetRow[], codes: string[]) => ({
    some: rows.filter((r) => r.accountCode && codes.includes(r.accountCode)),
    rest: rows.filter((r) => !(r.accountCode && codes.includes(r.accountCode))),
  });
  const a = split(b.assets, FIXED_ASSET_CODES);
  const l = split(b.liabilities, LONG_TERM_LIABILITY_CODES);
  const equityRows = [...toRows(b.equity), ...(b.netIncome !== 0 ? [{ key: 'net-income', name: 'Net income (current period)', amount: b.netIncome }] : [])];

  const assets: Group[] = [
    { title: 'Current Assets', rows: toRows(a.rest), subtotalLabel: 'Total Current Assets' },
    { title: 'Fixed Assets', rows: toRows(a.some), subtotalLabel: 'Total Fixed Assets' },
  ].filter((g) => g.rows.length > 0);
  const liabilities: Group[] = [
    { title: 'Current Liabilities', rows: toRows(l.rest), subtotalLabel: 'Total Current Liabilities' },
    { title: 'Long-term Liabilities', rows: toRows(l.some), subtotalLabel: 'Total Long-term Liabilities' },
  ].filter((g) => g.rows.length > 0);
  const equity: Group[] = equityRows.length > 0 ? [{ title: 'Equity', rows: equityRows, subtotalLabel: 'Total Equity' }] : [];

  return {
    assets,
    totalAssets: b.totalAssets,
    liabilities,
    totalLiabilities: b.totalLiabilities,
    equity,
    totalEquity: roundMoney(b.totalEquity + b.netIncome),
    totalLiabilitiesAndEquity: roundMoney(b.totalLiabilities + b.totalEquity + b.netIncome),
  };
}

function GroupBlock({ group }: { group: Group }) {
  return (
    <div className="mb-4">
      <p className="mb-1 text-sm font-semibold">{group.title}</p>
      <ul className="divide-y text-sm">
        {group.rows.map((r) => (
          <li key={r.key} className="flex justify-between gap-4 py-1.5 pl-3">
            <span>{r.name}</span>
            <span className="tabular-nums">{wholeAmount(r.amount)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-4 py-1.5 pl-3 font-medium">
          <span>{group.subtotalLabel}</span>
          <span className="tabular-nums">{wholeAmount(sum(group.rows))}</span>
        </li>
      </ul>
    </div>
  );
}

function Side({ title, groups, totalLabel, total }: { title: string; groups: Group[]; totalLabel: string; total: number }) {
  return (
    <div className="flex flex-col p-4 sm:p-6">
      <h2 className="mb-3 border-b pb-2 text-base font-semibold">{title}</h2>
      <div className="flex-1">
        {groups.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded.</p> : groups.map((g) => <GroupBlock key={g.title} group={g} />)}
      </div>
      <div className="mt-2 flex justify-between gap-4 border-t-2 pt-2 text-base font-semibold">
        <span>{totalLabel}</span>
        <span className="tabular-nums">{wholeAmount(total)}</span>
      </div>
    </div>
  );
}

/** The balance sheet as one table: Assets on the left, Liabilities and Equity on the right, each under its own heading, totals level at the bottom. */
export function BalanceSheetTable({ data }: { data: BalanceSheetResponse }) {
  const s = balanceSheetSides(data);
  return (
    <Card>
      <CardContent className="grid grid-cols-1 divide-y p-0 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <Side title="Assets" groups={s.assets} totalLabel="Total Assets" total={s.totalAssets} />
        <Side
          title="Liabilities & Equity"
          groups={[...s.liabilities, ...s.equity]}
          totalLabel="Total Liabilities & Equity"
          total={s.totalLiabilitiesAndEquity}
        />
      </CardContent>
    </Card>
  );
}
