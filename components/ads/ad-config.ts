export const adsenseClient = process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_CLIENT ?? '';
export const adsenseEnabled = process.env.NEXT_PUBLIC_ADSENSE_ENABLED === 'true';
export const adsenseClientIsValid = /^ca-pub-\d{16}$/.test(adsenseClient);

export const adSlots = {
  banner: process.env.NEXT_PUBLIC_ADSENSE_SLOT_BANNER ?? '',
  inFeed: process.env.NEXT_PUBLIC_ADSENSE_SLOT_IN_FEED ?? '',
  sidebar: process.env.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR ?? '',
  gameDetail: process.env.NEXT_PUBLIC_ADSENSE_SLOT_GAME_DETAIL ?? '',
} as const;
