# Street Hoops portal review builds

These static exports are local 1v1, free practice, court selection and Move Lab. They do not authenticate players or write competitive results. Keep using the separate CrazyGames online target and the hosted web application for server modes. Do not upload one portal's SDK to a different portal.

From the application directory, use the locked Node dependencies and a Chromium executable in CHROMIUM_PATH. The browser test requires Python Playwright, as in the other browser checks.

```bash
set -eu
npm ci
for portal in local gamepix poki yandex playgama gamesnacks
do
  node build-offline.mjs arcade "$portal"
done
python tests/browser-arcade.py
python scripts/package-arcade.py /path/to/approved-art
```

The art directory must contain icon.jpg (512 by 512) and banner.jpg (1920 by 1080) with cleared rights. The test captures live client screenshots for the GameSnacks candidate. Review the shots before uploading. The ZIP files appear under dist/arcade. The local package has no SDK. Playgama uses its CDN bridge with a default config for preview. Confirm platform IDs, settings, localization and ad placements before distribution. GamePix uses manual load and first play, Poki uses game loading and gameplay transitions, Yandex uses its hosted /sdk.js, and GameSnacks expects its SDK injected by the host. GameSnacks can call an interstitial on a CPU rematch and stores the personal best through platform storage. The other exports do not request commercial ads.

All platform calls in the browser fixture use local doubles. Before a commercial upload, test live SDK lifecycle, account requirements, ad behavior and payout eligibility inside each developer console. Do not treat the presence of a ZIP or a publisher email as release approval. No backend migration is needed. Rollback by reverting the isolated branch or restoring the previous platform upload.
