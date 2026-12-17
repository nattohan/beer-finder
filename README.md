# Beer Finder

Find nearby pubs and shops for any beer, check prices at the big retailers in one tap, and keep your own price log. Free to run: no account, no AI and no API keys.

## Download

Get the latest **BeerFinder.apk** (Android) and **BeerFinder.exe** (Windows) from the [Releases page](../../releases/latest).

On Android: open the release page in Chrome, tap **BeerFinder.apk**, then tap **Open** when the download finishes and allow Chrome to install apps when asked.

## Features

- Search 199 popular beers (brewery, style, ABV, country) or type any beer
- Nearby pubs, bars, beer gardens, off-licences and supermarkets from OpenStreetMap, sorted by distance
- "Listed as serving" when a place's map entry names the beer's brewery
- Links to confirm stock: pub menu, website, Untappd venue, menu search; "Find it at Tesco" and other retailers for chain shops
- Price links: Trolley, Tesco, Sainsbury's, Asda, Morrisons, Waitrose, Ocado, Beer Hawk, Amazon UK, Untappd, Google Shopping; Mercator for Slovenia
- Price log ranked by price per 500 ml, favourites, and "My best deals"
- Use my location (Android)

## Building

- Web app: `www/` (plain HTML and JavaScript)
- Android: `npm install`, then `npm run apk` (needs the Android SDK). Release signing reads `/mnt/project-files/beer-finder/build/signing/keystore.properties`.
- Windows: `cd desktop && npm install electron electron-builder && npm run build`

Map data © OpenStreetMap contributors.
