import { adsenseClient, adsenseClientIsValid, adsenseEnabled } from './ad-config';

export function AdSenseScript() {
  if (process.env.NODE_ENV !== 'production' || !adsenseEnabled || !adsenseClientIsValid) return null;

  return (
    <script
      async
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseClient}`}
    />
  );
}
