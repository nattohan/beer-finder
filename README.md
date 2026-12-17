# Beer Finder

Find nearby pubs and shops for any beer, check prices at the big retailers in one tap, and keep your own price log. Free to run: no account and no AI.

## Download

**iPhone (and any phone or computer):** open [nattohan.github.io/beer-finder](https://nattohan.github.io/beer-finder/) in Safari, tap **Share**, then **Add to Home Screen**. On Android Chrome, use ⋮ → **Add to Home screen** / **Install app**.

**Android:** [Download BeerFinder.apk](https://github.com/nattohan/beer-finder/raw/main/downloads/BeerFinder.apk) (version 1.5). Open this page in Chrome while signed in to GitHub, tap the link, then tap **Open** when the download finishes and allow Chrome to install apps when asked.

**Windows:** the EXE is too big for a GitHub file (110 MB), so get it from the Claude project.

## Features

- Search 199 popular beers (brewery, style, ABV, country) or type any beer
- Nearby pubs, bars, beer gardens, off-licences and supermarkets from OpenStreetMap, sorted by distance
- "Listed as serving" when a place's map entry names the beer's brewery
- Links to confirm stock: pub menu, website, Untappd venue, menu search; "Find it at Tesco" and other retailers for chain shops
- Wider search: one-tap searches of Reddit, forums, hotukdeals, pub reviews, Tripadvisor, Numbeo city averages, Untappd and RateBeer
- Price links: Trolley, Tesco, Sainsbury's, Asda, Morrisons, Waitrose, Ocado, Majestic, PerfectDraft, Amazon UK, Untappd, Google Shopping; Mercator for Slovenia
- **What the web says**: a short daily summary of web prices and availability for popular beers (and any beer someone logs), made each morning by a free Google Gemini job in GitHub Actions. The app just downloads the result, so using it costs nothing.
- Shared price log: prices anyone logs are shared anonymously (Firebase Firestore), ranked by price per 500 ml; you can delete your own
- Favourites and "My best deals"
- Use my location (Android)

## Building

- Web app: `www/` (plain HTML and JavaScript)
- Android: `npm install`, then `npm run apk` (needs the Android SDK). Release signing reads `/mnt/project-files/beer-finder/build/signing/keystore.properties`.
- Windows: `cd desktop && npm install electron electron-builder && npm run build`

Map data © OpenStreetMap contributors.

## Shared prices

Prices go to the Firebase project `beer-finder-8fa4f` (Firestore collection `prices`). Each install signs in anonymously. The Firestore rules only accept well-formed entries (price 0–500, known sizes, short names, current timestamp, the writer's own uid) and only let people delete their own entries. Config is in `www/config.js`.
