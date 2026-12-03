import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteFooter } from './site-footer';

export function LegalPage({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro: string; children: ReactNode }) {
  return (
    <main className="legal-shell">
      <header className="legal-header">
        <Link href="/" aria-label="Return to Courtside"><Image src="/courtside-logo.png" alt="Courtside" width={48} height={48} preload /></Link>
        <Link href="/">Back to games</Link>
      </header>
      <article className="legal-content">
        <span>{eyebrow}</span>
        <h1>{title}</h1>
        <p className="legal-intro">{intro}</p>
        <p className="legal-updated">Last updated December 3, 2026</p>
        {children}
      </article>
      <SiteFooter />
    </main>
  );
}
