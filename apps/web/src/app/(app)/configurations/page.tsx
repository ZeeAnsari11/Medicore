'use client';

import { PageAccessGuard } from '@/components/layout/page-access-guard';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@medicore/ui';

export default function ConfigurationsPage() {
  return (
    <PageAccessGuard requires="configurations:read">
      <PageHeader title="Configurations" description="Business-wide settings." />

      <Card className="lg:max-w-xl">
        <CardHeader>
          <CardTitle className="text-base">Nothing to configure yet</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Settings for your business will appear here.
        </CardContent>
      </Card>
    </PageAccessGuard>
  );
}
