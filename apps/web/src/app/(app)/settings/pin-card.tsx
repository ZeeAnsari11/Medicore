'use client';

import { useState, type FormEvent } from 'react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, toast } from '@medicore/ui';
import { pinProblem, usePin } from '@/hooks/use-pin';
import { usePinLock } from '@/components/layout/pin-lock';

/** The lock PIN: one per user, the same on the web app and the PWA. */
export function PinCard() {
  const { configured, save, remove } = usePin();
  const { lock } = usePinLock();
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = pinProblem(pin);
    if (problem) return setError(problem);
    if (pin !== confirm) return setError('PINs do not match');
    setError(null);
    try {
      await save.mutateAsync(pin);
      setPin('');
      setConfirm('');
      toast.success(configured ? 'PIN changed' : 'PIN set');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the PIN');
    }
  };

  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, ''));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Lock PIN</CardTitle>
        <CardDescription>
          Locks the screen when you step away. The same PIN opens the web app and the mobile app; it never replaces your password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={submit} className="grid gap-3 sm:max-w-sm">
          <div className="space-y-1.5">
            <Label htmlFor="new-pin">{configured ? 'New PIN' : 'PIN'} (4–12 digits)</Label>
            <Input id="new-pin" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={digits(setPin)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-pin">Confirm PIN</Label>
            <Input id="confirm-pin" type="password" inputMode="numeric" autoComplete="new-password" value={confirm} onChange={digits(setConfirm)} />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={save.isPending}>{configured ? 'Change PIN' : 'Set PIN'}</Button>
            {configured && (
              <>
                <Button type="button" variant="outline" onClick={lock}>Lock now</Button>
                <Button type="button" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: () => toast.success('PIN removed') })}>
                  Remove PIN
                </Button>
              </>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
