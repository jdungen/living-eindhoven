# Overdracht: Living Eindhoven (stand 10 december 2026)

Voor een volgende Claude-sessie of chat die aan Living Eindhoven verder werkt. Geschreven door de sessie op de Mac mini
(`macmini-brug`). Vraag bij twijfel aan Jan, niet aan dit bestand. Geheimen staan hier niet in; alleen waar ze liggen.

## Wat het is

Een 3D-miniatuur van Eindhoven, Helmond en Oirschot in de browser, een stad in de open-source engine Living Boston. Jan wil er
later allerlei toepassingen op bouwen: het moet er eerst heel goed uitzien, daarna datalagen (bevolking, inkomen,
leeftijd, trends per wijk, kavels, bestemming).

- Repo: https://github.com/jdungen/living-eindhoven (openbaar, fork van RealMithrandir/living-boston). Eigen of
  klantgegevens horen dus niet in deze repo. De licentie van het origineel is nog niet gelezen.
- Uitrolbranch: `main` (sinds 10-12-2026; daarvoor `claude/living-eindhoven`, die via PR #5 in `main` is gemerged).
  PR's voor Eindhoven gaan naar `main`. Alles van de stad staat onder `cities/eindhoven/`.
- GitHub Actions draait niet op deze fork. Test daarom lokaal vóór een merge: `CITY=eindhoven npm test` en
  `npm run typecheck`.
- Tegels: branch `city-tiles`, nu versie `9f61d3313a` (199 MB in drie delen), vastgelegd in `cities/eindhoven/tiles.env`.
  De vorige versie `732b3ec837` staat er nog, voor terugzetten.

## Waar het draait

- Openbaar: https://livingeindhoven.nl (www.livingeindhoven.nl toont hetzelfde) en, blijvend, https://livingehv.vandendungen.com.
  Alle drie lopen via de Cloudflare-tunnel `living-eindhoven` (remotely managed, ingress `http://app:8787`) naar de NAS.
  De zone livingeindhoven.nl staat in hetzelfde Cloudflare-account als vandendungen.com. `PUBLIC_URL` = https://livingeindhoven.nl.
- Intern: http://vddcnas25:8787 (NAS, IP 192.168.97.10). `vddcnas25` resolvet op de Mac mini niet via curl; gebruik het
  IP of `vddcnas25.local`.
- Portainer op de NAS: http://192.168.97.10:9000, stack `living-eindhoven` (id 34, endpoint 3). De stack bouwt de image
  op de NAS uit git, de stap `tiles` haalt de tegels op, daarna starten `app` en `tunnel`.
- Stackvariabelen: `TUNNEL_TOKEN`, `COMPOSE_PROFILES=tunnel`, `PUBLIC_URL`, `AIRCRAFT_PROVIDER=adsb.fi` (sinds 12-12-2026; was adsb.lol), `NS_API_KEY`, en zodra aangevraagd `ADSB_LOL_API_KEY`, `OPENWATERS_TOKEN`, `EBIRD_API_KEY`, `KNMI_API_KEY` (KNMI-waarschuwingen).
  Portainer vervangt bij elke uitrol alle variabelen, dus altijd alle vijf meesturen.

Alleen de Mac mini kan de NAS en Portainer bereiken. Een cloudsessie kan wel code schrijven en pushen, maar niet uitrollen.

## Uitrollen (vanaf de Mac mini)

Werkkopie: `~/living-eindhoven`. Eén commando: `~/living-eindhoven/.deploy.sh`. Het leest zelf de geheimen:

| Geheim | Waar |
|---|---|
| Portainer-sleutel | sleutelhanger, item `portainer-api-key` |
| Cloudflare-token (tunnel) | sleutelhanger, item `cloudflare-tunnel-token` (verloopt 10-12-2027) |
| Cloudflare-token (DNS) | sleutelhanger, item `cloudflare-api-token`, gebruikt door `~/bin/cf` |
| NS-sleutel | `~/.living-eindhoven-ns-key` |

Controle na een uitrol: `/api/health` geeft `"ok":true`, `/city/meta.json` heeft de verwachte tegelversie,
`/stats/buurten.json` geeft 200.

## Tegels opnieuw bouwen

`CITY=eindhoven npm run bake` in de werkkopie (ongeveer 20 minuten met gevulde cache in `.geo/`, 40 minuten zonder).
Pas `bake.sh` niet aan terwijl een bake draait. Inpakken op macOS gaat niet met `tools/pack-city.sh` (dat vraagt GNU
tar): pak in met Python-tarfile (namen onder `city/`, gesorteerd), splits met `split -b 70m -d -a 2`, zet de delen op
`city-tiles` en werk `tiles.env` (bestand, sha256 van het geheel, aantal delen) en `deploy/RELEASE` bij.

De buurtcijfers zitten niet in de tegels: `cities/eindhoven/bake/cbs.py` schrijft ze naar
`cities/eindhoven/static/stats/`, dat met de app meegaat.
Aan het eind draait `cbs.py` ook `bake/gezondheid.py`, dat het thema Gezondheid (RIVM, tabel 50150NED) toevoegt;
alleen dat deel verversen kan met `python3 cities/eindhoven/bake/gezondheid.py` (alleen de standaardbibliotheek).

De hoofdbestemmingen (datalaag, keuze Bestemming) schrijft `cities/eindhoven/bake/bestemming.py` naar
`static/stats/bestemming.{json,png}`, op hetzelfde raster als de buurten. Het script vraagt een sleutel van Ruimtelijke
plannen v4 (`RUIMTELIJKE_PLANNEN_API_KEY` of `~/.living-eindhoven-ruimtelijke-plannen-key` op de Mac mini) en bewaart de
antwoorden in `.geo/ruimtelijke-plannen`. De app heeft de sleutel niet nodig. Draaien:
`CITY=eindhoven PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/eindhoven/bake/bestemming.py`.

Geluid en hitte (RIVM) schrijft `cities/eindhoven/bake/velden.py` naar `static/stats/velden.json` en `veld-*.png` (alleen
numpy nodig). De raadsverkiezing per stembureau schrijft `cities/eindhoven/bake/verkiezingen.py` naar
`static/stats/stemmen.json` (alleen de standaardbibliotheek); voor een volgende verkiezing de twee adressen bovenin en de
datum aanpassen. `?cijfer=geluid`, `?cijfer=hitte` en `?cijfer=stemmen` openen de kaarten meteen.

## Wat er op 10 december is gebouwd

- **Straten en pleinen** uit de ingemeten wegvlakken van de BGT (asfalt, klinkers, stoeptegels, pleinbestrating, rode
  fietspaden) in plaats van linten uit OpenStreetMap. Bake: `fetch_bgt_surfaces.py`, `bgt_layers.py`, `tools/bake/bake.py`;
  engine: `web/src/engine/ground.ts`.
- **Geen nep-gebouwen meer:** Overtures "Microsoft ML Buildings" zijn weggelaten (`bag_buildings.py`). Op de Markt waren
  dat de terrassen.
- **Datalaag buurtcijfers** (`web/src/ui/stats.ts`, kleuring in `web/src/engine/env.ts`): 24 kenmerken van het CBS voor
  335 buurten, 2014 tot en met 2026 (welke jaren per kenmerk gevuld zijn verschilt; de WOZ-waarde loopt tot 2025), als stand of trend, met filter, selectie per buurt of wijk (ook meerdere) en een
  eigen cijfer voor de selectie.
- **Kavels:** `/api/parcels` haalt percelen van het Kadaster (PDOK) per kaartvak op; grenzen zichtbaar onder 1,7 km,
  klik geeft aanduiding en oppervlakte.
- **Vliegtuigen op de grond:** een toestel dat landt en uit beeld verdwijnt, staat op een opstelplaats (S1 tot S14) tot
  het weer gezien wordt (`server/src/adapters/air/aircraft.ts`).
- **Rustiger verkeer en witte middenstrepen** via `roads` in `city.json`; nevel maakt de stad van dichtbij niet meer wit.
- **Openbaar adres** met tunnel; belastingproef op het interne netwerk met 200 bezoekers in 20 seconden: geen fouten,
  processorpiek 43% van één kern, geheugen vlak rond 670 MB.

## Wat niet af of niet gecontroleerd is

- Vliegtuigen op de grond zijn door de Mac mini-sessie nog niet in het echt zien werken; de parkeerrichting (124 graden)
  is geschat. Commit 071deec (PR #1, van een andere sessie) laat ze ook na een herstart staan; die commit staat op de
  uitrolbranch maar is op 10 december nog niet uitgerold.
- De percentages gesimuleerd verkeer (30, 40 en 75%) zijn een schatting, geen meting.
- Tests: 61 geslaagd, 2 falen. Die twee zijn Boston-tests die tegen de Eindhovense tegels draaien.
- Cloudflare: "Email obfuscation" staat aan op het hele domein en Cloudflare voegt een eigen script toe dat de pagina
  blokkeert (alleen een melding in de console). Tegels, script en afbeeldingen komen al uit de Cloudflare-cache; alleen
  `meta.json` en `buurten.json` niet. Een cacheregel is dus niet nodig; de token mag ze ook niet beheren.
- De limiet per bezoeker vertrouwt de Cloudflare-header ook buiten Cloudflare om. Poort 8787 hoort niet rechtstreeks
  naar buiten open te staan.
- De voorwaarden van de NS-API zijn niet gelezen; Jan heeft besloten dat de NS-sleutel mag blijven.

## Wat Jan nog wil

1. **Bestemming**: gebouwd (bake/bestemming.py, zie boven). Sleutel aangevraagd op 10-12-2026, staat in Keeper.
2. **Google-fotomodus** naast het eigen model (Photorealistic 3D Tiles). Vraagt een Google Maps-sleutel met
   betaalaccount; voorwaarden en kosten eerst lezen.
3. **Echt verkeer** uit de meetlussen van het NDW; de engine volgt al entiteiten van het soort `roadsegment`.
4. Meer CBS-gegevens (vierkanten van 100 en 500 meter), Leefbaarometer, politiecijfers per buurt.
5. Uit de eerste overdracht, nog open: daken zijn grijs of bruin in plaats van rode pannen, de toren van de
   Sint-Petrusbasiliek is plat, een geschat bouwplan aan de Raiffeisenstraat is waarschijnlijk te hoog, de interface is
   Engels met Fahrenheit, tuinen en erven hebben één egale kleur.

## Handig bij het bekijken

In de browserconsole: `lb.clock.setLight(14)` zet daglicht, `lb.clock.preview='summer'` een zomerbeeld,
`lb.stats.toggle(true)` opent de datalaag; `?cijfer=woz` (of het id van een ander kenmerk) in de adresbalk opent hem meteen op dat kenmerk. De stad volgt het live weer; bij mist of regen is het beeld grijzer.
