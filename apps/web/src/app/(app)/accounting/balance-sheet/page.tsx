'use client';

import { karachiToday } from '@/lib/karachi-day';
import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { Alert, Badge, Input, Button } from '@medicore/ui';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { BalanceSheetTable } from './balance-sheet-table';
import { useBalanceSheet } from '@/hooks/use-ledger-reports';
import { roundMoney } from '@/lib/whole-amount';

function todayISO() {
  return karachiToday();
}

export default function BalanceSheetPage() {

  const branchFilter = useBranchFilter();
  const selectedBranchId = branchFilter.branchId;
  const [asOfDate, setAsOfDate] = useState(todayISO());

  const { balanceSheet, isLoading, error } = useBalanceSheet(selectedBranchId, asOfDate);


  return (
    <PageAccessGuard requires="acc_balance_sheet:read">

      <PageHeader
        report={<ReportButton
          split
          title={`Balance Sheet as of ${asOfDate}`}
          disabled={!balanceSheet}
          rows={
            balanceSheet
              ? [
                  ...balanceSheet.assets.map((r) => ({ Section: 'Assets', Account: r.accountName, Amount: roundMoney(r.amount) })),
                  { Section: 'Assets', Account: 'Total assets', Amount: roundMoney(balanceSheet.totalAssets) },
                  ...balanceSheet.liabilities.map((r) => ({ Section: 'Liabilities', Account: r.accountName, Amount: roundMoney(r.amount) })),
                  { Section: 'Liabilities', Account: 'Total liabilities', Amount: roundMoney(balanceSheet.totalLiabilities) },
                  ...balanceSheet.equity.map((r) => ({ Section: 'Equity', Account: r.accountName, Amount: roundMoney(r.amount) })),
                  { Section: 'Equity', Account: 'Net income (included in equity)', Amount: roundMoney(balanceSheet.netIncome) },
                  { Section: 'Equity', Account: 'Total equity', Amount: roundMoney(balanceSheet.totalEquity) },
                ]
              : []
          }
        />}
        back={{ href: '/accounting', label: 'Back to Accounting' }}
        title="Balance Sheet"
        description="Assets, liabilities, and equity as of a date."
        activeFilterCount={asOfDate !== todayISO() ? 1 : 0}
        tabsExtra={
          <div className="flex flex-wrap items-center gap-3">
            <Input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} className="w-40" aria-label="As of date" />
            <Button
              disabled={!(asOfDate !== todayISO())} variant="outline" size="sm" onClick={() => setAsOfDate(todayISO())}>
              Clear filters
            </Button>
          </div>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load balance sheet</span>
        </Alert>
      )}

      {isLoading || !balanceSheet ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-end">
            <Badge variant={balanceSheet.isBalanced ? 'outline' : 'destructive'}>
              {balanceSheet.isBalanced ? 'Balanced (Assets = Liabilities + Equity)' : 'Out of balance'}
            </Badge>
          </div>

          <BalanceSheetTable data={balanceSheet} />
        </div>
      )}
    </PageAccessGuard>
  );
}
