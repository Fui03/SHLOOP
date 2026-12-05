'use client';
import { useCallback, useEffect, useState } from 'react';

/** Load once on mount; `reload()` to refresh. */
export function useApi<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    load().then(setData, (e: unknown) => setError(String(e)));
  }, [load]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

export const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
export const rm = (x: number) =>
  `RM${x.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const int = (x: number) => x.toLocaleString('en-MY');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-11-04" → "4 Nov" (no Date parsing, so no time-zone drift). */
export const shortDate = (iso: string) => (iso ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}` : '');
