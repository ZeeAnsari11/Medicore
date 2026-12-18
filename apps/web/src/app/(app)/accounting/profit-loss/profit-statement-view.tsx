'use client';

import { useState } from 'react';
import { AlertCircle, Printer } from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Checkbox,
  FilterPanel,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@medicore/ui';
import { useManufacturers } from '@/hooks/use-manufacturers';
import { useDocumentPdf } from '@/hooks/use-document-pdf';
import { profitStatementQuery, useProfitStatement } from '@/hooks/use-ledger-reports';
import { wholeAmount } from '@/lib/whole-amount';

const ALL = '__all__';

/** 1,235; negatives in brackets like the printed statement. */
const money = (n: number) => {
  const text = wholeAmount(Math.abs(n));
  return n <= -0.5 ? `(${text})` : text;
};

function Line({ label, amount, bold, sub, indent }: { label: string; amount?: number; bold?: boolean; sub?: boolean; indent?: boolean }) {
  return (
    <div className={`grid grid-cols-[1fr_9rem_9rem] gap-2 py-1 text-sm ${bold ? 'font-semibold' : ''} ${indent ? 'pl-6' : ''}`}>
      <span>{label}</span>
      <span className="text-right tabular-nums">{sub && amount !== undefined ? money(amount) : ''}</span>
      <span className="text-right tabular-nums">{!sub && amount !== undefined ? money(amount) : ''}</span>
    </div>
  );
}

/** The margin-wise Profit & Loss Statement: stock-based cost of goods, with its filters and a PDF printout. */
export function ProfitStatementView({ branchId, from, to }: { branchId: string | null; from: string; to: string }) {
  const [manufacturerId, setManufacturerId] = useState<string>(ALL);
  const [excludeReturns, setExcludeReturns] = useState(false);
  const { manufacturers } = useManufacturers();
  const { openPdf, isOpening } = useDocumentPdf();

  const params = { branchId, from, to, manufacturerId: manufacturerId === ALL ? undefined : manufacturerId, excludeReturns };
  const { statement: s, isLoading, error } = useProfitStatement(params, from <= to);

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6 sm:gap-6">
          <FilterPanel activeCount={[manufacturerId !== ALL, excludeReturns].filter(Boolean).length}>
            <div className="w-full min-w-0 space-y-1 sm:w-auto sm:min-w-64">
              <Label className="text-xs text-muted-foreground">Company</Label>
              <Select value={manufacturerId} onValueChange={setManufacturerId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All companies</SelectItem>
                  {manufacturers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Checkbox checked={excludeReturns} onCheckedChange={(v) => setExcludeReturns(v === true)} />
              Exclude sale return from net sales
            </label>
          </FilterPanel>
          <Button className="ml-auto" disabled={isOpening || from > to} onClick={() => void openPdf(`/reports/profit-statement/pdf?${profitStatementQuery(params)}`)}>
            <Printer className="mr-2 h-4 w-4" />
            Print / PDF
          </Button>
        </CardContent>
      </Card>

      {(error || from > to) && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <span>{from > to ? '"From" must be on or before "To"' : 'Failed to load the profit & loss statement'}</span>
        </Alert>
      )}

      {isLoading || !s ? (
        from <= to && (
          <div className="flex h-96 items-center justify-center">
            <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
          </div>
        )
      ) : (
        <Card>
          <CardContent className="pt-6">
            <p className="mb-4 text-xs text-muted-foreground">
              Net Sales does not include sales tax. Stock is valued at batch purchase price; cost of goods sold = opening stock + purchases - closing stock.
              {s.manufacturerName ? ` Limited to ${s.manufacturerName}; expenses are not filtered by company.` : ''}
            </p>
            <Line label="Net Sales Gross" amount={s.grossSales} bold />
            <Line label="SalesTax Amount" amount={s.salesTax} indent />
            {!s.excludeReturns && <Line label="Sale Returns" amount={s.returns} indent />}
            <Line label="Net Sales (A)" amount={s.netSales} bold />
            <div className="my-2 border-t" />
            <Line label="Opening Stock (B)" amount={s.openingStock} sub indent />
            <Line label="Stock Purchases (C)" amount={s.purchases} sub indent />
            <Line label="Total Stock B+C (D)" amount={s.totalStock} sub bold indent />
            <Line label="Closing Stock (E)" amount={s.closingStock} sub indent />
            <Line label="Total Cost Of Goods Sold D-E (F)" amount={s.cogs} bold indent />
            <div className="my-2 border-t" />
            <Line label="Gross Profit A-F (G)" amount={s.grossProfit} bold />
            <Line label="Total Expenses (H)" amount={s.totalExpenses} bold />
            <Line label="Bonus Claimed (CP)" amount={s.bonusClaimedCp} bold />
            <Line label="Claimable Bonus (CP)" amount={s.bonusNotClaimedCp} bold />
            <Line label="Discount Claimed" amount={s.discountClaimed} bold />
            <Line label="Claimable Discounts" amount={s.discountNotClaimed} bold />
            <div className="my-2 border-t" />
            <Line label="Total Claim Value (ZZ)" amount={0} bold />
            <Line label="Total Other Income (CC)" amount={s.otherIncome ?? 0} bold />
            <Line label="Net Profit Before Tax G-H (I)" amount={s.netProfit} bold />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
