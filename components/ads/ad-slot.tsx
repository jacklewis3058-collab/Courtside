'use client';

import { useEffect, useRef } from 'react';
import { adSlots, adsenseClient, adsenseClientIsValid, adsenseEnabled } from './ad-config';

type AdPlacement = keyof typeof adSlots;

declare global {
  interface Window {
    adsbygoogle?: Record<string, unknown>[];
  }
}

export function AdSlot({ placement, className = '' }: { placement: AdPlacement; className?: string }) {
  const initialized = useRef(false);
  const slot = adSlots[placement];
  const isDevelopment = process.env.NODE_ENV !== 'production';
  const canLoad = !isDevelopment && adsenseEnabled && adsenseClientIsValid && /^\d+$/.test(slot);

  useEffect(() => {
    if (!canLoad || initialized.current) return;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      initialized.current = true;
    } catch {
      // AdSense retries rendering when its script is ready.
    }
  }, [canLoad]);

  if (!canLoad && !isDevelopment) return null;

  return (
    <aside className={`ad-placement ad-placement-${placement} ${className}`.trim()} aria-label="Advertisement">
      <span className="ad-label">Advertisement</span>
      {canLoad ? (
        <ins
          className="adsbygoogle"
          style={{ display: 'block' }}
          data-ad-client={adsenseClient}
          data-ad-slot={slot}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      ) : (
        <div className="ad-development-note">Ad placement preview · live ads are off in development</div>
      )}
    </aside>
  );
}
