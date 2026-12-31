'use client';

import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { AppearanceCard } from './appearance-card';
import { BackupCard } from './backup-card';
import { PinCard } from './pin-card';
import { usePermissions } from '@/hooks/use-permissions';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardHeader, CardTitle, Button } from '@medicore/ui';

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const { isAdmin } = usePermissions();
  const router = useRouter();

  const handleLogout = () => {
    logout();
    router.replace('/login');
  };

  return (
    <>
      <PageHeader title="Settings" description="Your account and workspace details." />

      <div className="grid grid-cols-1 gap-4 lg:max-w-3xl">
        <AppearanceCard />

        <PinCard />

        {isAdmin && <BackupCard />}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Row label="Username" value={user?.username ?? '—'} />
            <Row label="Role" value={user?.tenantRole ?? '—'} />
            <Row label="Tenant ID" value={user?.tenantId ?? '—'} mono />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Session</CardTitle>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={handleLogout}>
              Log out
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-border pb-2 last:border-0 last:pb-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={mono ? 'font-mono text-xs' : 'font-medium'}>{value}</span>
    </div>
  );
}
