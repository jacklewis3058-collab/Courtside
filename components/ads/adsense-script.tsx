import Script from 'next/script';
import { adsenseClient, adsenseClientIsValid, adsenseEnabled } from './ad-config';

export function AdSenseScript() {
  if (process.env.NODE_ENV !== 'production' || !adsenseEnabled || !adsenseClientIsValid) return null;

  return (
    <Script
      id="google-adsense"
      async
      strategy="beforeInteractive"
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseClient}`}
    />
  );
}
