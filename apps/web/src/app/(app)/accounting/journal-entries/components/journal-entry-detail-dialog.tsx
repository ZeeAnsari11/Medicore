'use client';

import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@medicore/ui';
import { JournalEntryStatus } from '@medicore/shared-types';
import type { JournalEntry } from '@medicore/shared-types';
import { moneyAmount } from '@/lib/whole-amount';
import { useAccounts } from '@/hooks/use-accounts';
import { useBranches } from '@/hooks/use-branches';
import { useJournalEntries } from '@/hooks/use-journal-entries';
import { usePermissions } from '@/hooks/use-permissions';
import { karachiDayOf } from '@/lib/karachi-day';

type Direction = 'CREDIT' | 'DEBIT';

interface JournalEntryDetailDialogProps {
  entry: JournalEntry | null;
  onOpenChange: (open: boolean) => void;
}

export function JournalEntryDetailDialog({ entry, onOpenChange }: JournalEntryDetailDialogProps) {
  const { accounts } = useAccounts();
  const { branches } = useBranches();
  const { has } = usePermissions();
  const { update, isUpdating } = useJournalEntries(null);

  const [editing, setEditing] = useState(false);
  const [direction, setDirection] = useState<Direction>('CREDIT');
  const [entryDate, setEntryDate] = useState('');
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');

  // A receipt moves money through the Cash account: debit is money in, credit is money out.
  const cashId = accounts.find((a) => a.systemKey === 'CASH')?.id;
  const cashLine = entry?.lines.find((l) => l.accountId === cashId);
  const type = cashLine ? (cashLine.debit > 0 ? 'Cash In' : 'Cash Out') : '—';
  const amount = cashLine ? Math.max(cashLine.debit, cashLine.credit) : (entry?.totalDebit ?? 0);
  const branch = branches.find((b) => b.id === entry?.branchId)?.name ?? '—';

  // Only a General Receipt that is still live can be edited, and it is edited in place.
  const canEdit = !!entry && entry.sourceType === 'MANUAL' && entry.status === JournalEntryStatus.POSTED && has('acc_journal_entries:update');
  const credit = direction === 'CREDIT';
  const otherId = accounts.find((a) => a.systemKey === (credit ? 'OTHER_INCOME' : 'OTHER_EXPENSES'))?.id ?? '';
  const value = Number(amountText) || 0;
  const canSave = value > 0 && !!cashId && !!otherId && description.trim().length > 0 && !!entryDate;

  // Leaving the dialog, or opening another receipt, drops any unsaved edit.
  useEffect(() => setEditing(false), [entry?.id]);

  const startEdit = () => {
    if (!entry) return;
    setDirection(cashLine && cashLine.credit > 0 ? 'DEBIT' : 'CREDIT');
    setEntryDate(karachiDayOf(entry.entryDate));
    setAmountText(String(amount));
    setDescription(entry.description);
    setEditing(true);
  };

  const save = async () => {
    if (!entry || !canSave) return;
    try {
      await update({
        id: entry.id,
        entryDate,
        description: description.trim(),
        lines: [
          { accountId: cashId!, debit: credit ? value : 0, credit: credit ? 0 : value },
          { accountId: otherId, debit: credit ? 0 : value, credit: credit ? value : 0 },
        ],
      });
      setEditing(false);
    } catch {
      // The toast shows the reason; stay in edit mode so nothing typed is lost.
    }
  };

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

        {entry && editing && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={direction} onValueChange={(v) => setDirection(v as Direction)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CREDIT">Credit (Cash In)</SelectItem>
                    <SelectItem value="DEBIT">Debit (Cash Out)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Amount</Label>
                <Input type="number" min="0" step="0.01" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Branch</Label>
                <div className="flex h-10 items-center text-sm">{branch}</div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={!canSave || isUpdating} onClick={save}>
                {isUpdating ? 'Saving...' : 'Save changes'}
              </Button>
            </DialogFooter>
          </div>
        )}

        {entry && !editing && (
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
            {canEdit && (
              <div className="col-span-2 flex justify-end">
                <Button type="button" variant="outline" size="sm" onClick={startEdit}>
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
