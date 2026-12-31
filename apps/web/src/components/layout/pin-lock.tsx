'use client';

import { createContext, useContext, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Lock } from 'lucide-react';
import { Button, Input, toast } from '@medicore/ui';
import { ApiError } from '@/lib/api-client';
import { useAuth } from '@/hooks/use-auth';
import { usePin } from '@/hooks/use-pin';

const LOCKED_KEY = 'medicore_locked';

const readLocked = () => {
  try {
    return window.sessionStorage.getItem(LOCKED_KEY) === '1';
  } catch {
    return false;
  }
};

interface PinLock {
  /** Locks the screen; without a PIN it sends the user to Settings to set one first. */
  lock: () => void;
}
const PinLockContext = createContext<PinLock>({ lock: () => {} });
export const usePinLock = () => useContext(PinLockContext);

/** The screen lock: covers the app until the user's PIN (the same one the PWA uses) is entered. A refresh stays locked. */
export function PinLockProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { configured, isLoading } = usePin();
  const [locked, setLocked] = useState(false);

  useEffect(() => setLocked(readLocked()), []);
  // A PIN removed elsewhere (or dropped after too many wrong tries) leaves nothing to unlock with.
  useEffect(() => {
    if (!isLoading && !configured && locked) unlock();
  }, [isLoading, configured, locked]);

  const unlock = () => {
    try {
      window.sessionStorage.removeItem(LOCKED_KEY);
    } catch {
      /* storage unavailable */
    }
    setLocked(false);
  };
  const lock = () => {
    if (!configured) {
      toast.error('Set a PIN first to lock the screen');
      router.push('/settings');
      return;
    }
    try {
      window.sessionStorage.setItem(LOCKED_KEY, '1');
    } catch {
      /* storage unavailable: the lock still holds until a refresh */
    }
    setLocked(true);
  };

  return (
    <PinLockContext.Provider value={{ lock }}>
      {children}
      {locked && <LockScreen onUnlock={unlock} />}
    </PinLockContext.Provider>
  );
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { verify } = usePin();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signOut = () => {
    logout();
    router.replace('/login');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await verify(pin);
      onUnlock();
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as { code?: string } | undefined) : undefined;
      if (body?.code === 'PIN_LOCKED_OUT') return signOut();
      setError(err instanceof Error ? err.message : 'Could not check the PIN');
    } finally {
      setBusy(false);
      setPin('');
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Locked" className="fixed inset-0 z-[100] flex items-center justify-center bg-background p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 shadow-lg">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Lock className="size-6" />
          </span>
          <h1 className="text-xl font-bold">Locked</h1>
          <p className="text-sm text-muted-foreground">Enter the PIN for {user?.username} to continue.</p>
        </div>
        <Input
          aria-label="PIN"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          className="text-center tracking-widest"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <Button className="w-full" disabled={busy || pin.length === 0}>Unlock</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={signOut}>
          Forgot PIN? Sign in with password
        </Button>
      </form>
    </div>
  );
}
