# Francorbois: how the 1967 road circuit was surveyed

The lap is traced from map data, not drawn by eye. Scripts read `dl/` (downloads) and write `w/` (working files) in
the current directory, so run them from a scratch folder, in this order:

| Script | What it does |
| --- | --- |
| `fetch.py` | downloads roads, buildings, land cover and water (Overture Maps) and the height models |
| `reg.py` | lines the racetrack-database centreline of the permanent circuit up with the map |
| `trace.py` | joins the parts of the 1967 lap, drops modern junctions, smooths it |
| `dem.py`, `prof.py` | heights along the road: lower envelope of two models, vertical curve at Eau Rouge |
| `data.py` | road-side width, 50 m terrain grid, 20 m woodland mask, houses |
| `export.py <out>` | writes `src/data/tracks/spa1967.data.js` |
| `line.mjs` + `line.py` | racing line, `src/data/tracks/spa1967.line.js` |
| `corners.mjs` | measures each corner, to check the table in `spa1967.js` |
| `train.mjs`, `race.mjs`, `scan.mjs`, `laps.mjs` | bots: training, race test, controller tests |

## Checked against

- Length 14,005 m, against the official 14,100 m (-0.7 %). The line sits a median 0.6 m from the mapped road.
- Relief 175 m: 469.5 m just before Les Combes, 294.5 m near Stavelot.
- Bots: about 3:37 a lap and 196 mph. In 1967: pole 3:28.1, fastest race lap 3:31.9, fastest car 196 mph.

## Estimated, not measured

- Road width (10 m throughout) and the camber of the bends.
- Eau Rouge and Raidillon's vertical curve: a 30 m height grid blurs it, so it is built from the quoted 17-18 % maximum.
- Les Combes: a roundabout covers the old bend, so it is the R 100 arc that joins the two surveyed straights.
- Woods and houses are where they stand today (the permanent circuit's clearings are filled back in).
- Pits, stands, hoardings, bales and crowd are placed from written descriptions and period practice.

## Sources

Overture Maps Foundation / OpenStreetMap contributors (ODbL); TUMFTM racetrack-database (LGPL-3.0, OSM-derived);
EU-DEM and Copernicus GLO-30 (c) European Union / ESA. The derived data file is offered under the ODbL.
