# Bronnen van Living Eindhoven

Living Eindhoven is een side hobby project van [Jan van den Dungen](https://vandendungen.com/), gebouwd op
[Living Boston](https://github.com/RealMithrandir/living-boston) van [Philip Anderson](https://pja.fyi) (MIT). De MIT-licentie geldt voor de code, niet voor de
gegevens: elke bron houdt haar eigen voorwaarden. Het volledige verslag per bron staat in
[registry/sources.json](registry/sources.json) en in de app onder About › All sources and their status. De vermelding in
de app zelf staat in `text.credits` in [city.json](city.json).

## Gebakken in de stad (tegels)

De tegels bevatten OpenStreetMap- en Overture-gegevens en vallen daarom onder de
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Houd deze vermelding erbij:

| Wat | Bron | Licentie |
|---|---|---|
| Gebouwvormen (LoD2.2) en dakhoogtes | [3D BAG](https://3dbag.nl/), TU Delft 3D geoinformation group en 3DGI | CC BY 4.0 |
| Gebouwen, adressen, bouwjaar, gebruik, gebouwen in aanbouw | BAG, Kadaster, via PDOK | CC0 1.0 |
| Maaiveld | [AHN](https://www.ahn.nl/) | CC0 1.0 |
| Straten, pleinen en paden (wegdeel) | BGT, gemeenten en andere bronhouders, via PDOK | CC BY 4.0 |
| Straatbomen en lantaarnpalen | BGT, via PDOK | CC BY 4.0 |
| Wijk- en buurtgrenzen | CBS Wijk- en Buurtkaart, via [PDOK](https://www.pdok.nl/) | CC BY 4.0 |
| Wegen, spoor, water, landgebruik, plaatsnamen, vliegtuigstandplaatsen | © [OpenStreetMap-bijdragers](https://www.openstreetmap.org/copyright) | ODbL 1.0 |
| Gebouwen buiten de 3D BAG, kustlijn | [Overture Maps Foundation](https://overturemaps.org/) | ODbL 1.0 |
| Dienstregeling | Landelijke GTFS van [OVapi](https://gtfs.ovapi.nl/) | CC0 1.0, lijnvormen ODbL 1.0 |

## Naast de tegels, op het moment opgehaald

| Wat | Bron | Licentie en voorwaarden |
|---|---|---|
| Hoofdbestemmingen in de datalaag | Ruimtelijke plannen (DSO, Informatiehuis Ruimte), bestemmingsplannen van de gemeenten, gebakken door `bake/bestemming.py` | CC0 1.0 (dataset "Ruimtelijke plannen Wro: Ruimtelijkeplannen.nl" op [data.overheid.nl](https://data.overheid.nl/dataset/83516-ruimtelijke-plannen-wro--ruimtelijkeplannen-nl), gelezen 10-12-2026); bronvermelding "Ruimtelijkeplannen.nl" uit beleefdheid. De API vraagt een gratis sleutel onder de [Fair Use Policy](https://developer.omgevingswet.overheid.nl/services/fair-use-policy/) van de DSO (gebruiken is accepteren); de sleutel zit alleen in de bake, niet in de app. Juridisch geldt alleen het plan zelf. |
| Buurtcijfers in de datalaag | CBS, Kerncijfers wijken en buurten | CC BY 4.0 |
| Gezondheid per buurt in de datalaag (thema Gezondheid) | RIVM, [Gezondheid per wijk en buurt](https://statline.rivm.nl/portal.html?_la=nl&_catalog=RIVM&tableId=50150NED) (tabel 50150NED), uit de Gezondheidsmonitor Volwassenen en Ouderen van GGD'en, CBS en RIVM | CC BY 4.0. Vermelding: "Gezondheidsmonitor Volwassenen en Ouderen, GGD'en/CBS/RIVM (bewerking o.b.v. SMAP-methodiek, RIVM)". Modelschattingen voor volwassenen, eens in de vier jaar (2012 tot 2024, volgende medio 2029). [Brabantscan](https://brabantscan.nl/) van de Brabantse GGD'en toont dezelfde soort cijfers, maar zonder open licentie of API; daarom de bron zelf. |
| Kavelgrenzen in de datalaag | Kadaster, kadastrale kaart, via PDOK | CC BY 4.0 (gelezen 10-12-2026). Geeft de ligging van grenzen bij benadering; er kunnen geen maten aan worden ontleend. |
| Bussen | OVapi GTFS-realtime, uit de NDOV-gegevens van de vervoerders | CC0 1.0 |
| Treinen | OVapi, en met een sleutel de NS API | Voorwaarden van de NS API zijn alleen ingelogd te lezen; nog nalezen vóór een openbare site |
| Wegafsluitingen, werkzaamheden, incidenten | [NDW](https://opendata.ndw.nu/) | CC0 1.0, vermelding gewaardeerd |
| Militaire oefeningen | Besluiten van de Militaire Luchtvaart Autoriteit in de [Staatscourant](https://zoek.officielebekendmakingen.nl/), via de SRU-zoekdienst van overheid.nl | Overheidspublicaties, geen auteursrecht (Auteurswet art. 11). Alleen aangekondigde gebieden en tijden; routinetraining boven de Oirschotse Heide (laagvlieggebied GLV 5) wordt niet aangekondigd en staat er als vast gebied. Militaire toestellen zelf blijven verborgen. |
| Vliegtuigen | [adsb.lol](https://adsb.lol/) | ODbL 1.0 |
| Vliegtuigen (alternatief) | [adsb.fi](https://adsb.fi/) | Alleen persoonlijk, niet-commercieel gebruik, met vermelding en link |
| Weer | [Open-Meteo](https://open-meteo.com/) | CC BY 4.0; de gratis API is alleen voor niet-commercieel gebruik |
| Schepen | [Open Waters AIS](https://openwaters.io/ais) | Gratis voor persoonlijk gebruik; commercieel na afspraak. Niet voor navigatie. |
| Satellieten en hemel | CelesTrak, NASA JPL | Publiek |
| Aardbevingen | USGS | Publiek domein |
| Vogelwaarnemingen (alleen met `EBIRD_API_KEY`) | [eBird](https://ebird.org/), Cornell Lab of Ornithology | Voorwaarden van de eBird API: niet-commercieel, met vermelding en link |
| Waarnemingen van dieren en planten | [iNaturalist](https://www.inaturalist.org/) | Licentie van elke waarnemer; alleen feiten en links worden getoond |

## Niet gebruikt

P2000-meldingen (Alarmeringen.nl, Livep2000, AlarmeringDroid, 112meldingen, P2000-online en een P2000-API op RapidAPI)
en KNMI-waarschuwingen staan in de registry als `restricted`: hun voorwaarden of toegang laten dit gebruik niet toe.
Brugopeningen van NDW zijn bekeken en afgewezen.

## Commercieel of niet

De site noemt zijn maker als persoon, zonder reclame of abonnementen, zodat het een persoonlijk, niet-commercieel project
blijft (besluit Jan, 10-12-2026: "niet made by vddungenconsultancy maar Jan van den Dungen"). `AIRCRAFT_PROVIDER` in
[deploy/stack.yml](deploy/stack.yml) staat toch standaard op `adsb.lol` (ODbL). Komt er ooit reclame of promotie op de
site, dan horen bij het weer (Open-Meteo) en de schepen (Open Waters) een betaald abonnement of een afspraak, of gaan
die bronnen uit met `DISABLE_ADAPTERS`: hun gratis toegang is alleen voor niet-commercieel gebruik.

Living Eindhoven is een onafhankelijk, niet-commercieel side hobby project en niet verbonden aan of goedgekeurd door de gemeenten, NS, Hermes,
Arriva, Bravo of een gegevensleverancier. Namen en merken zijn van hun eigenaren.
