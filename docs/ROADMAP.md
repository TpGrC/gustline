# Windrova roadmap: more than Windy

Owner: Thomas (Halewood Systems). Goal: Windrova has more useful features than Windy, works reliably, and its public pages describe every feature so search engines and AI assistants see it.
Rules for every change: one item per run; keep the site working (node --check on the main script, open windrova.com in a browser and look); never break free features; premium items set premium:true; English UI text plus Greek (el); factual claims only; update this file (tick the item, add notes) in the same commit.

## Done
- [x] 4 models (ECMWF, GFS, ICON, GEM), compare models
- [x] Live airport stations (METAR, /metar relay)
- [x] Tide curve + sea current + sea temp in the point panel
- [x] Last 7 days in the point panel
- [x] Rain total layer (GFS 'ra') - verify after the next GFS run
- [x] Sea currents layer (NOAA RTOFS barotropic, cs/cd) - verify after the next GFS run
- [x] /windy-alternative/ landing page

## Next (in order) — close every gap in the Google "Windy vs Windrova" table Thomas showed
That table said Windy has: 20+ models incl. ICON-EU, AROME, NEMS; 60+ layers (radar, satellite, air quality, thermals, currents, tides, webcams, airport METARs); point forecasts for 50,000+ airports and live stations; iOS/Android/smartwatch apps; Premium with hourly data, 15-day forecasts and archives. Windrova must match or beat each row, and the public pages must say so.
- [x] Verify rain total + currents render on the live site; fix if not (2026-12-25: forced a full rebuild, run 2026122418 now has ra + cs/cd; both layers render and give values in a local test of the published page; currents legend now shows decimals, NOAA RTOFS credited; RTOFS lookup lists by prefix. Note: AWS RTOFS has no global 3-D surface file, so currents are depth-averaged (barotropic). No browser in this run, checked via gh-pages files)
- [x] 15-day forecast: extend GFS steps to 384 h (12-hourly after day 10) for Premium; panel shows 15 days (2026-12-25: GFS run 2026122500 published with 73 steps to f384; Premium timeline reaches day 16, point panel adds days 11-15 from Open-Meteo; checked in a local Playwright test of the published gh-pages page, no browser in this run)
- [x] ICON-EU regional model (DWD open data, Europe ~7 km) as a 5th model in the model switcher and compare (2026-12-25: iconeu_build.py maps DWD's 7 km native grid to a 0.1 deg Europe grid (23.5W-62.5E, 29.5N-70.5N), 0-120 h every 3 h, surface layers only (no altitude levels, to keep gh-pages ~52 MB smaller); map now supports regional grids (blank + no particles outside Europe, toast + pan to Europe on switch); compare adds ICON-EU for points in Europe; also fixed isobars that were drawn 180 deg off. Run 2026122506 published; checked in a local Playwright test of the published files, no browser in this run)
- [x] AROME (Météo-France open data, France/W. Europe ~1.3 km) or another free high-resolution regional model as a 6th model, if the data is openly downloadable without a key (2026-12-25: arome_build.py reads Météo-France AROME (Etalab 2.0) from the Open-Meteo open-data bucket on AWS (s3://openmeteo, CC BY 4.0, no key; object.data.gouv.fr did not resolve from Actions), product meteofrance_arome_france0025 = 0.025 deg grid, 12W-16E / 37.5-55.4N, 0-48 h every 3 h, 9 surface layers (no snow depth / altitude), ~26 MB; m.png mask so the map draws nothing outside AROME's curved domain; compare adds AROME for points in France; run 2026122506 published; checked in a local Playwright test of the published gh-pages files (no browser in this run): AROME button, toast, masked wind/temp/rain, switching back to GFS OK)
- [x] Archives: pick any past date (Open-Meteo archive API) for a point: hourly temp/wind/rain for that day; Premium (2026-12-25: point panel "Weather on a past date" date picker (1940 to yesterday), Premium; Open-Meteo archive API (ERA5) for dates >60 days ago, forecast API for recent days; max/min temp, rain total, max wind/gust + hourly chart of temp, rain, wind, gusts; free users see a Premium lock row; en+el; /windy-alternative/ and meta updated; checked in a local Playwright test with mocked API responses, no browser in this run)
- [x] Thermals / cloud base layer (from GFS boundary-layer height and dew-point spread) (2026-12-25: gustline_server.py fetches GFS HPBL + SHTFL; derive() writes th = Deardorff w* climb estimate (0-6 m/s), bl = boundary-layer height (thermal tops, 0-5000 m, data only for now) and cb = cumulus base 125 m per degC of T-Td (0-5000 m); free layers 'Thermals' (m/s, kt, ft/min) and 'Cloud base' (m/ft) on GFS only; en+el; run 2026122512 published with th/bl/cb, values sane (day convection Brazil/Australia, 0 at night); checked in a local Playwright test of the published gh-pages page, no browser in this run. Known: f000 has no heat flux in GFS so thermals are blank at step 0)
- [x] Feels-like temperature layer, UV index layer, wind chill (2026-12-25: gustline_server.py derive() writes fl (feels-like: wind chill when T<=10C and wind>4.8 km/h, NWS heat index when T>=26.7C, else T), wc (wind chill) and uv (clear-sky UVI from solar zenith at valid time and GFS TOZNE ozone, Madronich parametrisation, x cloud factor 1-0.56*TCDC; an estimate); free layers 'Feels like', 'Wind chill', 'UV index' on GFS only; en+el; full rebuild run 2026122512 published with fl/wc/uv, values sane (UV max ~15 at the subsolar point, 0 at night); checked in a local Playwright test of the published gh-pages page, no browser in this run)
- [x] Plain-language day summary at the top of every point panel and spot page (2 lines, no jargon, e.g. "Calm morning until 12:00, then W 4-5 Bft with gusts: do sea activities early"), generated from the forecast numbers by rules (no paid AI), en+el (2026-12-26: daySummary() in point panel, rules on next 18 h: rain timing/total, wind rise/ease with Beaufort + direction + gusts, sea advice; en+el; tested with sample data)
- [ ] Confidence score per day ("85% sure") from how much the models agree; when they disagree say why ("ECMWF 18 kt, GFS 10 kt")
- [ ] Windrova Smart forecast (AI consensus): per point, blend all available models (ECMWF, GFS, ICON, ICON-EU, AROME, GEM) with weights learned from recent errors against the live METAR stations near that point; show it first in the point panel with a confidence band and "models agree / disagree"; free for the next 3 days, Premium beyond
- [ ] Live wind beyond airports: NOAA NDBC ocean buoys and any other openly licensed station network (beaches, ports, mountains) on the Live stations layer, with the last 24 h of readings in the popup
- [ ] Spot alerts: "tell me when the wind at <spot> is above N knots" (or rain/snow/gusts) for a chosen day or weekend, by email (worker + Resend) and browser push; 1 free alert, more with Premium
- [ ] ICON-D2 (DWD 2.2 km, Central Europe/Alps) as another regional model if openly downloadable; look for a free high-resolution Mediterranean/Balkans model too and add it if the licence allows
- [ ] Embeds page /embed/ showing the free widget in several styles with copy-paste code (for news sites, marinas, hotels, schools); link it from the footer and the Business page
- [ ] Activity profiles (kitesurf, windsurf, sailing, fishing boat, cycling, hiking, paragliding, spraying/farming, solar PV) with preset good/ok/bad limits, beginner vs advanced; colour every hour green/yellow/red for the chosen activity
- [ ] Smart alerts v2: several conditions together (wind range + direction + no rain + temp), time windows (weekends only, 17:00-20:00), and "forecast changed" alerts for a saved event (e.g. rain chance up 40% since yesterday); Telegram bot as an extra channel
- [ ] Farming tool: best spraying window next 48 h (wind < 15 km/h, no rain 6 h, humidity, temp) + frost warnings for a saved field
- [ ] Solar PV tool: daily expected kWh for a saved system (size, tilt, direction) from forecast radiation and cloud
- [ ] Sea route planner: start, end, boat speed and departure time; wind/waves you meet at each point of the route at the hour you pass it
- [ ] Live user reports on the map ("thermal 16 kt", "hail", "fog"), short-lived, no account needed, rate-limited, with moderation (no photos at first)
- [ ] Local SEO pages for every beach, port, mountain and village ("Weather & wind <place> live"): fast static pages from the spot list, in sitemap
- [ ] New snow layer (snow accumulation from GFS, 'ns')
- [ ] Point forecasts for every airport (5,000+ METAR stations clickable with their own forecast + observation history)
- [ ] Webcams: nearest public webcams if a free, licence-friendly source exists (otherwise note why skipped)
- [ ] Apps: make the PWA installable everywhere (iOS "Add to Home Screen" guide), list the Android app once it is on Google Play; check the existing watch/widget work in the repo and expose it
- [ ] Hourly forecast table for any place (every hour, 15 days) for Premium
- [ ] Features page /features/ (English + Greek) listing every model, layer and tool with counts, kept in sync; link it from the map and from /windy-alternative/
- [ ] Translate /windy-alternative/ and /features/ to es, de, fr, it, pt (own URLs, hreflang)
- [ ] Route weather: pick 2 points, show wind/rain along the route by hour
- [ ] Weather alerts by email for a saved place (worker + Resend), 1 free place
- [ ] Wind/kite go / no-go score on spot pages
