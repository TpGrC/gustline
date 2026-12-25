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

## Next (in order)
- [ ] Verify rain total + currents render on the live site; fix if not
- [ ] New snow layer (snow accumulation from GFS snow depth change, 'ns')
- [ ] Feels-like temperature layer (from t, wind, humidity; client side)
- [ ] UV index on the point panel hourly row (Open-Meteo uv_index)
- [ ] Route weather: pick 2 points (drive/sail/fly), show wind/rain along the route by hour
- [ ] Weather alerts by email for a saved place (via the worker + Resend), free 1 place
- [ ] 14-day outlook in the point panel (Open-Meteo ECMWF/GFS ensemble mean) for Premium
- [ ] Wind/kite "go / no-go" score per spot on spot pages
- [ ] Features page /features/ in English + Greek listing every layer and tool (keep in sync)
- [ ] Translate /windy-alternative/ to es, de, fr, it, pt (own URLs, hreflang)
- [ ] Webcam links: nearest public webcams if a free, licence-friendly source exists (otherwise skip)
