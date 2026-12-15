'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Card, CardContent, Input, Switch, toast } from '@medicore/ui';
import type { Branch } from '@medicore/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { BRANCHES_QUERY_KEY } from '@/hooks/use-branches';
import { CUSTOMERS_QUERY_KEY } from '@/hooks/use-customers';
import { useTenantQuery, useTenantQueryClient } from '@/lib/tenant-query';

interface RemarksConfig {
  total: number;
  enabled: number;
  allEnabled: boolean;
  branchEnabled: boolean;
}

/** Shrinks a scanned signature to a small JPEG on white (the API accepts about 90 KB), so any phone photo or scan can be picked. */
async function shrinkScan(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 400 / bitmap.width, 200 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

const textareaCls =
  'flex min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

export function InvoiceRemarksCard({ branchId, branch, canEdit }: { branchId: string | null; branch?: Branch; canEdit: boolean }) {
  const queryClient = useTenantQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const configKey = ['configurations', 'invoice-remarks', branchId];
  const { data, isLoading } = useTenantQuery({
    queryKey: configKey,
    queryFn: () => apiFetch<RemarksConfig>(`/customers/invoice-remarks-config?branchId=${branchId}`),
    enabled: !!branchId,
  });
  const stampKey = ['configurations', 'stamp', branchId, branch?.hasStampImage ?? false];
  const stamp = useTenantQuery({
    queryKey: stampKey,
    queryFn: () => apiFetch<{ dataUrl: string | null }>(`/branches/${branchId}/stamp-image`),
    enabled: !!branchId && !!branch?.hasStampImage,
  });

  const toggle = useMutation({
    mutationFn: (enabled: boolean) => apiFetch<RemarksConfig>('/customers/invoice-remarks-config', { method: 'PATCH', body: { branchId, enabled } }),
    onSuccess: (result, enabled) => {
      queryClient.setQueryData(configKey, result);
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: CUSTOMERS_QUERY_KEY });
      toast.success(enabled ? 'Turned on for every customer of this branch' : 'Turned off for every customer of this branch');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Failed to save'),
  });

  const [notes, setNotes] = useState(branch?.invoiceNotes ?? '');
  const [remarks, setRemarks] = useState(branch?.invoiceRemarks ?? '');
  const [notes2, setNotes2] = useState(branch?.invoiceNotes2 ?? '');
  const [title, setTitle] = useState(branch?.stampTitle ?? '');
  const [name, setName] = useState(branch?.stampName ?? '');
  useEffect(() => {
    setNotes(branch?.invoiceNotes ?? '');
    setRemarks(branch?.invoiceRemarks ?? '');
    setNotes2(branch?.invoiceNotes2 ?? '');
    setTitle(branch?.stampTitle ?? '');
    setName(branch?.stampName ?? '');
  }, [branch?.invoiceNotes, branch?.invoiceRemarks, branch?.invoiceNotes2, branch?.stampTitle, branch?.stampName, branchId]);
  const dirty = notes !== (branch?.invoiceNotes ?? '') || remarks !== (branch?.invoiceRemarks ?? '') || notes2 !== (branch?.invoiceNotes2 ?? '') || title !== (branch?.stampTitle ?? '') || name !== (branch?.stampName ?? '');

  const done = () => queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
  const fail = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Failed to save');
  const save = useMutation({
    mutationFn: () => apiFetch(`/branches/${branchId}/invoice-notes`, { method: 'PATCH', body: { invoiceNotes: notes, invoiceRemarks: remarks, invoiceNotes2: notes2, stampTitle: title, stampName: name } }),
    onSuccess: () => { done(); toast.success('Saved'); },
    onError: fail,
  });
  const upload = useMutation({
    mutationFn: async (file: File) => apiFetch(`/branches/${branchId}/stamp-image`, { method: 'PUT', body: { dataUrl: await shrinkScan(file) } }),
    onSuccess: () => { done(); toast.success('Stamp uploaded'); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => apiFetch(`/branches/${branchId}/stamp-image`, { method: 'DELETE' }),
    onSuccess: () => { done(); toast.success('Stamp removed'); },
    onError: fail,
  });
  const busy = save.isPending || upload.isPending || remove.isPending;
  const off = !canEdit || !branchId;

  return (
    <Card className="mt-4 lg:max-w-2xl">
      <CardContent className="space-y-4 pt-4 sm:pt-6">
        <div className="flex items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="text-sm font-medium">Show Remarks on Sales Invoice</p>
            <p className="text-sm text-muted-foreground">
              Prints Note 1, the Remarks (these and the sale&apos;s own), Note 2 and the pharmacist stamp at the bottom of every sale invoice of the selected
              branch. Turns the option on or off for every customer of the branch; a customer can still be switched off on its own.
              {data && data.total > 0 && data.branchEnabled && !data.allEnabled && (
                <> On for {data.enabled} of {data.total} customers; the others were turned off one by one.</>
              )}
            </p>
          </div>
          <Switch
            aria-label="Show Remarks on Sales Invoice"
            checked={data?.branchEnabled ?? branch?.showInvoiceRemarks ?? true}
            disabled={off || isLoading || toggle.isPending}
            onCheckedChange={(v) => toggle.mutate(v)}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invoiceNotes" className="text-sm font-medium">Note 1</label>
          <textarea
            id="invoiceNotes"
            dir="auto"
            className={textareaCls}
            disabled={off}
            maxLength={2000}
            placeholder="Printed first. One paragraph per line. Urdu is supported."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invoiceRemarks" className="text-sm font-medium">Remarks</label>
          <textarea
            id="invoiceRemarks"
            dir="auto"
            className={textareaCls}
            disabled={off}
            maxLength={2000}
            placeholder='Printed after the "Remarks:" label, before the remarks typed on the sale.'
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="invoiceNotes2" className="text-sm font-medium">Note 2</label>
          <textarea
            id="invoiceNotes2"
            dir="auto"
            className={textareaCls}
            disabled={off}
            maxLength={2000}
            placeholder="Printed last (terms, expiry clause...). One paragraph per line."
            value={notes2}
            onChange={(e) => setNotes2(e.target.value)}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="stampTitle" className="text-sm font-medium">Stamp title</label>
            <Input id="stampTitle" disabled={off} maxLength={60} placeholder="PHARMACIST" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="stampName" className="text-sm font-medium">Name under the stamp</label>
            <Input id="stampName" disabled={off} maxLength={80} placeholder="Amina Akram" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <Button disabled={off || !dirty || busy} onClick={() => save.mutate()}>Save</Button>

        <div className="space-y-2">
          <p className="text-sm font-medium">Stamp / signature image</p>
          {stamp.data?.dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={stamp.data.dataUrl} alt="Stamp" className="h-16 rounded border bg-white p-1" />
          ) : (
            <p className="text-sm text-muted-foreground">{branch?.hasStampImage ? 'Loading…' : 'No image uploaded yet.'}</p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = '';
            }}
          />
          <div className="flex gap-2">
            <Button variant="outline" disabled={off || busy} onClick={() => fileRef.current?.click()}>
              {branch?.hasStampImage ? 'Replace image' : 'Upload image'}
            </Button>
            {branch?.hasStampImage && (
              <Button variant="outline" disabled={off || busy} onClick={() => remove.mutate()}>Remove</Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">Scan or photo of the signature; it is shrunk automatically.</p>
        </div>
      </CardContent>
    </Card>
  );
}
