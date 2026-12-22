import { useCallback, useMemo, useState } from 'react';

/**
 * Tracks the columns switched off in a DataTable's Columns menu so the page's report leaves them out too. Pass
 * `onHiddenColumnsChange` to the DataTable and `hiddenColumns` to the ReportButton. `aliases` maps a table heading to the
 * report's heading where they differ (e.g. { Description: 'Notes' }); keep it a module constant.
 */
export function useHiddenColumns(aliases?: Record<string, string>) {
  const [headers, setHeaders] = useState<string[]>([]);
  const onHiddenColumnsChange = useCallback((_ids: string[], hidden: string[]) => {
    setHeaders((prev) => (prev.length === hidden.length && prev.every((h, i) => h === hidden[i]) ? prev : hidden));
  }, []);
  const hiddenColumns = useMemo(() => headers.map((h) => aliases?.[h] ?? h), [headers, aliases]);
  return { hiddenColumns, onHiddenColumnsChange };
}
