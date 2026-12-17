'use client';

import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Pill } from 'lucide-react';
import { Button, Card, CardContent, toast } from '@medicore/ui';
import { apiFetch, ApiError } from '@/lib/api-client';
import { COMPANY_LOGO_QUERY_KEY } from '@/hooks/use-company-logo';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

/** Shrinks the picked logo to a small JPEG on white (the API accepts about 90 KB), so any photo or file can be used. */
async function shrinkLogo(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 480 / bitmap.width, 240 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** The company logo: one for the whole company (every branch). Shown instead of the Medicore logo in the apps and printed on every PDF and invoice. */
export function CompanyLogoCard({ canEdit }: { canEdit: boolean }) {
  const queryClient = useTenantQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const logo = useTenantQuery({
    queryKey: COMPANY_LOGO_QUERY_KEY,
    queryFn: () => apiFetch<{ dataUrl: string | null }>('/company-logo'),
  });

  const done = () => queryClient.invalidateQueries({ queryKey: COMPANY_LOGO_QUERY_KEY });
  const fail = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Failed to save');
  const upload = useMutation({
    mutationFn: async (file: File) => apiFetch('/company-logo', { method: 'PUT', body: { dataUrl: await shrinkLogo(file) } }),
    onSuccess: () => { done(); toast.success('Logo saved'); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => apiFetch('/company-logo', { method: 'DELETE' }),
    onSuccess: () => { done(); toast.success('Logo removed; the Medicore logo shows again'); },
    onError: fail,
  });
  const busy = upload.isPending || remove.isPending;
  const off = !canEdit || busy;
  const has = !!logo.data?.dataUrl;

  return (
    <Card className="mb-4 lg:max-w-2xl">
      <CardContent className="space-y-3 pt-4 sm:pt-6">
        <div className="space-y-1">
          <p className="text-sm font-medium">Company logo</p>
          <p className="text-sm text-muted-foreground">
            One logo for the whole company, for every branch. Shown instead of the Medicore logo in the app, and printed at the top of every report PDF and
            invoice. Without one, the Medicore logo is used.
          </p>
        </div>
        <div className="flex h-20 items-center justify-center rounded-md border bg-white p-2">
          {logo.data?.dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo.data.dataUrl} alt="Company logo" className="max-h-full max-w-full object-contain" />
          ) : logo.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-700">
                <Pill className="h-4 w-4 text-white" />
              </span>
              Medicore logo (default)
            </span>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg"
          aria-label="Logo file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file);
            e.target.value = '';
          }}
        />
        <div className="flex gap-2">
          <Button variant="outline" disabled={off} onClick={() => fileRef.current?.click()}>
            {has ? 'Replace logo' : 'Upload logo'}
          </Button>
          {has && (
            <Button variant="outline" disabled={off} onClick={() => remove.mutate()}>
              Remove
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
