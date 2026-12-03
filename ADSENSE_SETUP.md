# Courtside AdSense setup

The website is configured for publisher `ca-pub-7896203632960891`. The production AdSense tag is enabled; development mode never loads it. Explicit placements remain empty until their ad-unit slot IDs are configured.

## 1. Create responsive ad units

In Google AdSense, create four responsive display ad units for the banner, in-feed, sidebar, and game-detail positions. Add their numeric slot IDs to the corresponding environment variables in `.env.example`.

## 2. Add production environment variables

Set the slot variables from `.env.example` in the Netlify site settings and redeploy. `NEXT_PUBLIC_ADSENSE_ENABLED` is the global kill switch; set it to `false` to stop all live AdSense loading. The global script and live ad requests are always blocked in development mode.

## 3. Publish Google's certified consent message

In AdSense, open **Privacy & messaging**, create a **European regulations** message for `courtsidecbb.com`, use `https://courtsidecbb.com/privacy` as the privacy-policy URL, and publish it. Choose the consent options appropriate for the site and enable consent mode if desired. Google's message is a Google-certified CMP and is delivered through the AdSense tag already installed by this project. Do not run a second CMP at the same time.

## 4. Verify the seller record

After deployment, confirm that `https://courtsidecbb.com/ads.txt` shows:

`google.com, pub-7896203632960891, DIRECT, f08c47fec0942fa0`

AdSense may take time to crawl and recognize the file.
