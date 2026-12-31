'use client';

import dynamic from 'next/dynamic';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Plus } from 'lucide-react';
import { ReportButton } from '@/components/layout/report-button';
import { useShownRows } from '@/hooks/use-shown-rows';
import { PageHeader } from '@/components/layout/page-header';
import { PageAccessGuard } from '@/components/layout/page-access-guard';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@medicore/ui';
import { useAccounts } from '@/hooks/use-accounts';
import { DateRangeFilter } from '@/components/layout/stat-cards';
import { usePermissions } from '@/hooks/use-permissions';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { useJournalEntries } from '@/hooks/use-journal-entries';
import { JournalEntryStatus } from '@medicore/shared-types';
import type { JournalEntry } from '@medicore/shared-types';
import { OpenFromUrl } from '@/components/open-from-url';
import { moneyAmount, roundMoney } from '@/lib/whole-amount';
import { useHiddenColumns } from '@/hooks/use-hidden-columns';

const JournalEntryDialog = dynamic(() => import('./components/journal-entry-dialog').then((m) => m.JournalEntryDialog));
const JournalEntryDetailDialog = dynamic(() => import('./components/journal-entry-detail-dialog').then((m) => m.JournalEntryDetailDialog));

export default function JournalEntriesPage() {
  const { has } = usePermissions();

  const branchFilter = useBranchFilter();
  const selectedBranchId = branchFilter.branchId;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detailEntry, setDetailEntry] = useState<JournalEntry | null>(null);

  const { entries, isLoading, error } = useJournalEntries(selectedBranchId);
  // Only receipts entered on this screen; system entries (sales, payments, expenses, claimed bonus / discount...) live in their own pages and the ledgers.
  const receipts = useMemo(() => entries.filter((e) => e.sourceType === 'MANUAL'), [entries]);

  // Date range and Credit (Cash In) / Debit (Cash Out) narrow the table and the Download Report alike.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<'ALL' | 'CREDIT' | 'DEBIT'>('ALL');
  const { accounts } = useAccounts();
  const cashId = accounts.find((a) => a.systemKey === 'CASH')?.id;
  const isCashIn = (e: JournalEntry) => !!e.lines.find((l) => l.accountId === cashId && l.debit > 0);
  const day = (e: JournalEntry) => new Date(e.entryDate).toLocaleDateString('en-CA');
  const visible = useMemo(
    () =>
      receipts.filter(
        (e) =>
          (!from || day(e) >= from) &&
          (!to || day(e) <= to) &&
          (kind === 'ALL' || !cashId || (kind === 'CREDIT' ? isCashIn(e) : !isCashIn(e))),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [receipts, from, to, kind, cashId],
  );
  const shown = useShownRows(visible);
  const reportColumns = useHiddenColumns();
  const reportEntries = shown.rows;
  const ranged = !!(from || to);

  // Opened from a link elsewhere (?open=<id>), e.g. a ledger row.
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (!openId) return;
    const match = entries.find((e) => e.id === openId);
    if (match) {
      setDetailEntry(match);
      setOpenId(null);
    }
  }, [openId, entries]);


  const columns = useMemo<ColumnDef<JournalEntry>[]>(
    () => [
      { id: 'entryNumber', accessorFn: (e) => e.receiptNumber ?? e.entryNumber, header: 'Entry #' },
      { accessorKey: 'entryDate', header: 'Date', cell: ({ getValue }) => new Date(getValue() as string).toLocaleDateString() },
      { accessorKey: 'description', header: 'Description' },
      { accessorKey: 'totalDebit', header: 'Debit', cell: ({ getValue }) => moneyAmount(getValue() as number) },
      { accessorKey: 'totalCredit', header: 'Credit', cell: ({ getValue }) => moneyAmount(getValue() as number) },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => {
          const status = getValue() as JournalEntryStatus;
          return <Badge variant={status === JournalEntryStatus.REVERSED ? 'secondary' : 'default'}>{status}</Badge>;
        },
      },
    ],
    [],
  );

  return (
    <PageAccessGuard requires="acc_journal_entries:read">

      <PageHeader
        report={<ReportButton
            hiddenColumns={reportColumns.hiddenColumns}
          title="General Receipts"
          subtitle={ranged ? `${from || 'start'} to ${to || 'today'}` : 'All dates'}
          info={kind === 'ALL' ? undefined : [`Type: ${kind === 'CREDIT' ? 'Credit (Cash In)' : 'Debit (Cash Out)'}`]}
          totalColumns={['Debit', 'Credit']}
          rows={reportEntries.map((e) => ({
            'Entry #': e.receiptNumber ?? e.entryNumber,
            Date: day(e),
            Description: e.description,
            Debit: roundMoney(e.totalDebit),
            Credit: roundMoney(e.totalCredit),
            Status: e.status,
          }))}
        />}
        back={{ href: '/accounting', label: 'Back to Accounting' }}
        title="General Receipts"
        description="Record money received that is not a sale, plus every posted entry — sales, purchases, payments, expenses and returns."
        actions={
          <div className="flex items-center gap-3">
            <Button disabled={!has('acc_journal_entries:create')} onClick={() => setDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New Receipt
            </Button>
          </div>
        }
      />

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <span>Failed to load journal entries</span>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex h-96 items-center justify-center">
          <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
        </div>
      ) : (
        <DataTable
          onHiddenColumnsChange={reportColumns.onHiddenColumnsChange}
          onFilteredRowsChange={shown.onFilteredRowsChange}
          columns={columns}
          data={visible}
          hideClearFilters
          rowsPerPageInline
          searchClassName="w-52"
          toolbar={
            <>
              <DateRangeFilter inline compact from={from} to={to} onChange={(r) => { setFrom(r.from); setTo(r.to); }} />
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All types</SelectItem>
                  <SelectItem value="CREDIT">Credit (Cash In)</SelectItem>
                  <SelectItem value="DEBIT">Debit (Cash Out)</SelectItem>
                </SelectContent>
              </Select>
            </>
          }
          searchPlaceholder="Search entries..."
          onRowClick={(row) => setDetailEntry(row)}
        />
      )}

      <JournalEntryDialog open={dialogOpen} branchId={selectedBranchId} onOpenChange={setDialogOpen} />
      <Suspense fallback={null}>
        <OpenFromUrl onOpen={setOpenId} />
      </Suspense>

      <JournalEntryDetailDialog entry={detailEntry && (entries.find((e) => e.id === detailEntry.id) ?? detailEntry)} onOpenChange={(open) => !open && setDetailEntry(null)} />
    </PageAccessGuard>
  );
}
