import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Nav } from '@/components/Nav';
import s from './layout.module.css';
import './globals.css';

export const metadata: Metadata = { title: 'Shloop · Merchant' };

/** Shell. Written once at kickoff; a new page is a new folder in app/ plus one line in components/Nav.tsx. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className={s.shell}>
          <Nav />
          <main className={s.main}>{children}</main>
        </div>
      </body>
    </html>
  );
}
