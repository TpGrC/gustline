# Windrova

Global weather map by Halewood Systems. Wind, gusts, temperature, rain, clouds, pressure, humidity, thunderstorms and snow, with a 10-day timeline.

- Map data: NOAA GFS 0.5° model, downloaded and processed automatically every 6 hours by GitHub Actions.
- Point forecasts and place search: Open-Meteo.
- Map: Leaflet with Esri basemaps.

## SEO pages
Run in this order: `node tools/build_city_pages.js && node tools/build_spot_pages.js && node tools/build_spot_pages_i18n.js` (each step rewrites part of sitemap.xml).
