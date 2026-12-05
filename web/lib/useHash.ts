'use client';
import { useEffect, useState } from 'react';

const readHash = () => window.location.hash.slice(1) || null;

/** The raw fragment without "#", and a setter that follows browser back/forward. */
export function useHash() {
  const [hash, setHash] = useState<string | null>(null);

  useEffect(() => {
    const read = () => setHash(readHash());
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const navigate = (fragment: string) => {
    window.location.hash = fragment;
    setHash(readHash());
  };

  return [hash, navigate] as const;
}
