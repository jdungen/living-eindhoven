# Living Eindhoven

**A miniature Eindhoven that runs on the region's real open data.** Buses, trains, planes and ships move where they really are,
the weather is the weather outside, and every neighbourhood carries its own figures.

**See it live: [livingeindhoven.nl](https://livingeindhoven.nl)**

A side hobby project by [Jan van den Dungen](https://vandendungen.com/). Built on
[Living Boston](https://github.com/RealMithrandir/living-boston) by [Philip Anderson](https://pja.fyi), and part of
[Living World](https://world.pja.fyi), a globe of places other people have built.

![Eindhoven's centre and station at dusk, as a 3D miniature](cities/eindhoven/static/media/poster.jpg)

## What is in it

- **The Brainport region.** Eindhoven, Helmond, Oirschot and the airport between them, with every building from the
  3D BAG's measured models, ground from the AHN laser scans, and streets, street trees and lamps from the BGT.
  Click a building for what the BAG says about it: year built, use, homes and address.
- **Planes, including on the ground.** Aircraft from adsb.lol around Eindhoven Airport (EHEH). Because receivers barely
  see the apron, aircraft on the ground are placed on their stands from the airport's own arrivals and departures board.
  Military traffic from the air base stays hidden.
- **Trains and buses.** Buses where their operators report them (OVapi GTFS-realtime). Trains from the timetable and their
  live delays, or where NS reports them when the server has an NS API key.
- **Ships** on the canals, from Open Waters AIS.
- **Weather** from Open-Meteo: sun, cloud, rain, wind and visibility shape the scene.
- **Roads.** Closures, road works and incidents from NDW.
- **Sun on your terrace.** Pick a day and a terrace, or tap any spot: until when it has the sun, from the measured buildings around it.
- **Neighbourhood figures.** CBS key figures per district and neighbourhood, and a Health theme with RIVM's estimates per
  neighbourhood from the Gezondheidsmonitor (GGD'en, CBS and RIVM).
- **Noise, heat and votes.** In the same panel: the RIVM's maps of yearly noise and of the urban heat island, and the council
  election of 2026 as a column at every polling station.
- **Also:** satellites, earthquakes, wildlife sightings, the years slider, search, playback and source health from the engine.
- **In Dutch and English.** A button changes the language; until you choose, the browser's language decides. Either way it is metric: °C, km/h and metres, a 24-hour clock and day-month dates.

Every item shows its source, its age, and whether it is *observed, estimated, scheduled, historical* or *simulated*.

## Sources and licences

The full list, with the licence and terms of each source, is in
**[cities/eindhoven/DATA_SOURCES.md](cities/eindhoven/DATA_SOURCES.md)** (in Dutch). In short:

| | Source | Licence |
|---|---|---|
| Buildings | [3D BAG](https://3dbag.nl/) (TU Delft 3D geoinformation group and 3DGI), BAG (Kadaster) | CC BY 4.0, CC0 |
| Ground | [AHN](https://www.ahn.nl/) | CC0 |
| Streets, trees, lamps, parcels, boundaries | BGT, Kadaster and CBS through [PDOK](https://www.pdok.nl/) | CC BY 4.0 |
| Map, roads, water | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Overture Maps](https://overturemaps.org/) | ODbL 1.0 |
| Neighbourhood figures | CBS Kerncijfers wijken en buurten | CC BY 4.0 |
| Health per neighbourhood | RIVM, Gezondheidsmonitor Volwassenen en Ouderen, GGD'en/CBS/RIVM | CC BY 4.0 |
| Noise and heat | RIVM, Geluid in Nederland and Stedelijk hitte-eiland effect | Public domain |
| Council election 2026 | [Kiesraad](https://www.kiesraad.nl/), places from [Waar is mijn stemlokaal](https://waarismijnstemlokaal.nl/data) | CC0 |
| Buses, trains | [OVapi](https://gtfs.ovapi.nl/) (NDOV), optionally the NS API | CC0, NS terms |
| Roads | [NDW](https://opendata.ndw.nu/) | CC0 |
| Aircraft | [adsb.lol](https://adsb.lol/), the Eindhoven Airport board | ODbL 1.0 |
| Weather | [Open-Meteo](https://open-meteo.com/) | CC BY 4.0, free API non-commercial |
| Ships | [Open Waters AIS](https://openwaters.io/ais) | Free for personal use |

Because the baked tiles contain OpenStreetMap and Overture data, the tile package is offered under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Living Eindhoven is a personal,
non-commercial project. Several free feeds (Open-Meteo, Open Waters, adsb.fi) allow only non-commercial use, so check
their terms before you run a copy with advertising or for a business.

## Run it

Needs Node 22.12 or newer (or Node 20.19 and later 20 releases).

```sh
git clone https://github.com/jdungen/living-eindhoven && cd living-eindhoven
npm install
CITY=eindhoven node cities/eindhoven/deploy/fetch-tiles.mjs   # the baked city, checksum verified
npm run build
CITY=eindhoven npm start                                      # http://localhost:8787
```

No keys are needed. `CITY=eindhoven npm run dev` gives hot reload on port 5173. Copy `.env.example` to `.env` to set
`CITY=eindhoven` once, and optionally an NS API key for live train positions.

**Rebuild the city yourself** instead of downloading it: `CITY=eindhoven npm run bake`
([cities/eindhoven/bake.sh](cities/eindhoven/bake.sh) says what it fetches). Needs [uv](https://docs.astral.sh/uv/)
and several GB of disk.

**Deploy it** with Docker: [docs/DEPLOY.md](docs/DEPLOY.md) and the Portainer stack in
[cities/eindhoven/deploy/](cities/eindhoven/deploy/).

**Tests:** `CITY=eindhoven npm test` and `npm run typecheck`.

## Using it

Drag to pan, right-drag to turn and tilt, scroll to zoom. On touch, pinch and twist. Click anything; double-click a vehicle to ride along.
`/` search · `L` layers · `P` places · `T` time and playback · `U` underground · `M` ambient · `X` Christmas film (or open the page with `?film`) · `H` hide interface · `?` about

The address bar is a link to what you see: the camera, the thing you clicked (a road closure, a bus, a building)
and any layer you switched on. Whoever opens it lands on the same view with the same card open. A thing that has
since stopped reporting gives a short note instead. The format is in [web/src/ui/share.ts](web/src/ui/share.ts).

## How it is built

Everything about Eindhoven is in [cities/eindhoven/](cities/eindhoven/): the city's settings and texts in `city.json`,
the bake, and the local adapters for the airport board, NDW, OVapi and NS. The engine around it is Living Boston's and
names no place. How it works: [ARCHITECTURE.md](ARCHITECTURE.md), [writing an adapter](docs/ADAPTERS.md),
[starting a new city](docs/NEW_CITY.md).

## Contributing

Living Eindhoven is meant to grow with the people who know the region. Ideas, bug reports and pull requests for
Eindhoven and Brainport are welcome: a local feed that should be in it, a neighbouring town, a layer, a building that
looks wrong, or a fix to the texts.

- **Have an idea or found something off?** Open an [issue](https://github.com/jdungen/living-eindhoven/issues), or start a
  conversation in [Discussions](https://github.com/jdungen/living-eindhoven/discussions).
- **Want to build something?** Pick an open issue or propose your own, and send a pull request to `main`. Everything about
  Eindhoven lives in [cities/eindhoven/](cities/eindhoven/); a new source is usually one small adapter
  ([how](docs/ADAPTERS.md)). Run `CITY=eindhoven npm test` and `npm run typecheck` before you send it.
- **Thinking of your own fork for this region?** Join in here instead, so there is one Living Eindhoven that keeps
  improving. A fork for another city is a different story: start from [Living Boston](https://github.com/RealMithrandir/living-boston).

Changes that are useful to every city, not only Eindhoven, are offered back to Living Boston.

## Credits

**Built on [Living Boston](https://github.com/RealMithrandir/living-boston) by [Philip Anderson](https://pja.fyi).**
The engine, the rendering and most of what you see come from his work; this fork adds the city of Eindhoven. The original
README, about Boston and about forking, is kept in [LIVING_BOSTON.md](LIVING_BOSTON.md). The About panel in the app shows
"Built on Living Boston" and "Part of Living World", as Living Boston asks of every fork.

The Christmas film with its snow globe, sleigh and tree lights was made for
[Living Paris](https://github.com/CousinCombey/living-paris) by John Kouto (MIT); this fork gives it a route through Eindhoven.

Code is [MIT](LICENSE), © Living Boston contributors. Data keeps its own licences. Not affiliated with or endorsed by the
municipalities, Eindhoven Airport, NS, Hermes, Arriva, Bravo or any data provider. Not for navigation or safety decisions.
