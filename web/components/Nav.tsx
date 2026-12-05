'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import s from './Nav.module.css';

const LINKS = [
  { href: '/', label: 'Business overview' },
  { href: '/suggestions', label: 'AI suggestions' },
  { href: '/products', label: 'Products' },
  { href: '/experiments', label: 'A/B tests' },
  { href: '/enquiries', label: 'Buyer questions' },
  { href: '/events', label: 'Shop events' },
  { href: '/more', label: 'More' },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className={s.nav}>
      <strong className={s.brand}>Shloop</strong>
      <span className={s.store}>Merchant dashboard</span>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path === l.href ? 'page' : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
