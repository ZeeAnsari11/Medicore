'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle, Badge } from '@medicore/ui';
import { JournalEntryStatus } from '@medicore/shared-types';
import type { JournalEntry } from '@medicore/shared-types';
import { moneyAmount } from '@/lib/whole-amount';
import { useAccounts } from '@/hooks/use-accounts';
import { useBranches } from '@/hooks/use-branches';

interface JournalEntryDetailDialogProps {
  entry: JournalEntry | null;
  onOpenChange: (open: boolean) => void;
}

export function JournalEntryDetailDialog({ entry, onOpenChange }: JournalEntryDetailDialogProps) {
  const { accounts } = useAccounts();
  const { branches } = useBranches();

  // A receipt moves money through the Cash account: debit is money in, credit is money out.
  const cashId = accounts.find((a) => a.systemKey === 'CASH')?.id;
  const cashLine = entry?.lines.find((l) => l.accountId === cashId);
  const type = cashLine ? (cashLine.debit > 0 ? 'Cash In' : 'Cash Out') : '—';
  const amount = cashLine ? Math.max(cashLine.debit, cashLine.credit) : (entry?.totalDebit ?? 0);
  const branch = branches.find((b) => b.id === entry?.branchId)?.name ?? '—';

  return (
    <Dialog open={!!entry} onOpenChange={(open) => !open && onOpenChange(false)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {entry?.entryNumber}
            {entry && (
              <Badge variant={entry.status === JournalEntryStatus.REVERSED ? 'secondary' : 'outline'}>{entry.status}</Badge>
            )}
          </DialogTitle>
        </DialogHeader>

        {entry && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-muted-foreground">Type: </span>
              {type}
            </div>
            <div>
              <span className="text-muted-foreground">Amount: </span>
              {moneyAmount(amount)}
            </div>
            <div>
              <span className="text-muted-foreground">Date: </span>
              {new Date(entry.entryDate).toLocaleDateString()}
            </div>
            <div>
              <span className="text-muted-foreground">Branch: </span>
              {branch}
            </div>
            <div className="col-span-2">
              <span className="text-muted-foreground">Description: </span>
              {entry.description}
            </div>
            {entry.reversalOfEntryId && (
              <div className="col-span-2 text-muted-foreground">Reverses entry {entry.reversalOfEntryId}</div>
            )}
            {entry.reversedByEntryId && (
              <div className="col-span-2 text-muted-foreground">Reversed by entry {entry.reversedByEntryId}</div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
