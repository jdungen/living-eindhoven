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
| Bomen van de gemeente Eindhoven (plek, hoogteklasse, soort) | [data.eindhoven.nl, dataset "bomen"](https://data.eindhoven.nl/explore/dataset/bomen/) | Publiek domein |
| Wijk- en buurtgrenzen | CBS Wijk- en Buurtkaart, via [PDOK](https://www.pdok.nl/) | CC BY 4.0 |
| Wegen, spoor, water, landgebruik, plaatsnamen, vliegtuigstandplaatsen | © [OpenStreetMap-bijdragers](https://www.openstreetmap.org/copyright) | ODbL 1.0 |
| Gebouwen buiten de 3D BAG, kustlijn | [Overture Maps Foundation](https://overturemaps.org/) | ODbL 1.0 |
| Dienstregeling | Landelijke GTFS van [OVapi](https://gtfs.ovapi.nl/) | CC0 1.0, lijnvormen ODbL 1.0 |

## Meegeleverd met de app

| Wat | Bron | Licentie |
|---|---|---|
| Monumenten en cultuurhistorisch waardevolle panden, kunst uit de wederopbouw, struikelstenen | data.eindhoven.nl, datasets [monumenten](https://data.eindhoven.nl/explore/dataset/monumenten/), [wederopbouwkunst](https://data.eindhoven.nl/explore/dataset/wederopbouwkunst/) en [struikelstenen-punt](https://data.eindhoven.nl/explore/dataset/struikelstenen-punt/) | Publiek domein |
| Gebouwen met een artikel, foto of rijksmonumentnummer | [Wikidata](https://www.wikidata.org/); de tekst en de foto komen van Wikipedia en Wikimedia Commons als iemand een gebouw opent | CC0; tekst CC BY-SA 4.0, foto's per foto vermeld |
| Bebouwd gebied per kaartjaar, 1560 tot 2012 | data.eindhoven.nl, [stadsontwikkeling in de Erfgoedkaart](https://data.eindhoven.nl/explore/dataset/stadsontwikkeling-in-erfgoedkaart-historisch-landschap/) | Publiek domein |
| Luchtfoto's 2016 tot en met 2026, per tegel doorgegeven | Beeldmateriaal Nederland, via [PDOK](https://www.pdok.nl/) | CC BY 4.0 |

## Naast de tegels, op het moment opgehaald

| Wat | Bron | Licentie en voorwaarden |
|---|---|---|
| Wandelroutes (LAW's, streekpaden, wandelknooppuntennetwerk, lokale wandelingen), fietsroutes (fietsknooppuntennetwerk, LF-routes en EuroVelo, overige bewegwijzerde fietsroutes, MTB-routes), ruiterroutes en ruiterpaden, als lagen onder Nature | © [OpenStreetMap-bijdragers](https://www.openstreetmap.org/copyright), via de Overpass API, gebakken door `bake/routes.py` in `static/overlays` | ODbL 1.0. Vrijwilligers tekenen de routes na van de bordjes; de officiële bestanden van Wandelnet en het Fietsplatform (Landelijke Routedatabank) vallen onder de Geo Gedeeld-licentie "voor beleidsdoeleinden" en staan op PDOK alleen als kaartbeeld (WMS); Staatsbosbeheer, Natuurmonumenten, Brabants Landschap en Visit Brabant bieden geen open licentie of API; Strava verbiedt in zijn API Policy tonen aan anderen, geaggregeerd gebruik (heatmap) en gebruik in reclame (gelezen 11-12-2026). Geen route-advies: kijk ter plekke naar de bordjes. |
| Hoofdbestemmingen in de datalaag | Ruimtelijke plannen (DSO, Informatiehuis Ruimte), bestemmingsplannen van de gemeenten, gebakken door `bake/bestemming.py` | CC0 1.0 (dataset "Ruimtelijke plannen Wro: Ruimtelijkeplannen.nl" op [data.overheid.nl](https://data.overheid.nl/dataset/83516-ruimtelijke-plannen-wro--ruimtelijkeplannen-nl), gelezen 10-12-2026); bronvermelding "Ruimtelijkeplannen.nl" uit beleefdheid. De API vraagt een gratis sleutel onder de [Fair Use Policy](https://developer.omgevingswet.overheid.nl/services/fair-use-policy/) van de DSO (gebruiken is accepteren); de sleutel zit alleen in de bake, niet in de app. Juridisch geldt alleen het plan zelf. |
| Buurtcijfers in de datalaag, waaronder de gemiddelde WOZ-waarde van woningen (thema Wonen) | CBS, Kerncijfers wijken en buurten (tabellen 2014 tot en met 2026, gebakken door `bake/cbs.py`) | CC BY 4.0. De WOZ-waarde per adres (wozwaardeloket.nl) is openbaar, maar massaal of geautomatiseerd uitlezen mag niet; daarom het buurtgemiddelde van het CBS, en op de kaart van een woning een knop die het adres kopieert en het loket opent (de app haalt zelf niets op). |
| Gezondheid per buurt in de datalaag (thema Gezondheid) | RIVM, [Gezondheid per wijk en buurt](https://statline.rivm.nl/portal.html?_la=nl&_catalog=RIVM&tableId=50150NED) (tabel 50150NED), uit de Gezondheidsmonitor Volwassenen en Ouderen van GGD'en, CBS en RIVM | CC BY 4.0. Vermelding: "Gezondheidsmonitor Volwassenen en Ouderen, GGD'en/CBS/RIVM (bewerking o.b.v. SMAP-methodiek, RIVM)". Modelschattingen voor volwassenen, eens in de vier jaar (2012 tot 2024, volgende medio 2029). [Brabantscan](https://brabantscan.nl/) van de Brabantse GGD'en toont dezelfde soort cijfers, maar zonder open licentie of API; daarom de bron zelf. |
| Geluid in de datalaag | RIVM, [Geluid in Nederland](https://data.overheid.nl/dataset/7133-geluid-in-nederland--lden-) (Lden, alle bronnen samen, 10 m), gebakken door `bake/velden.py` | Publiek domein. Berekend, indicatief. |
| Hitte in de datalaag | RIVM, [Stedelijk hitte-eiland effect](https://data.overheid.nl/dataset/30398-stedelijk-hitte-eiland-effect--uhi--in-nederland) (versie 2022, 10 m), gebakken door `bake/velden.py` | Publiek domein. Berekend. |
| Gemeenteraadsverkiezingen 2026 per stembureau in de datalaag | Uitslag: Kiesraad, [Verkiezingsuitslagen Gemeenteraad 2026](https://data.overheid.nl/dataset/verkiezingsuitslagen-gemeenteraad-2026). Plek: [Waar is mijn stemlokaal](https://waarismijnstemlokaal.nl/data) van Open State Foundation. Gebakken door `bake/verkiezingen.py` | CC0 1.0 (beide) |
| Kavelgrenzen in de datalaag | Kadaster, kadastrale kaart, via PDOK | CC BY 4.0 (gelezen 10-12-2026). Geeft de ligging van grenzen bij benadering; er kunnen geen maten aan worden ontleend. |
| Bussen | OVapi GTFS-realtime, uit de NDOV-gegevens van de vervoerders | CC0 1.0 |
| Treinen | OVapi, en met een sleutel de NS API | Voorwaarden van de NS API zijn alleen ingelogd te lezen; nog nalezen vóór een openbare site |
| Waterstanden (oppervlaktewater en grondwater) | [Dommelportaal, Waterschap De Dommel](https://www.dommel.nl/waterdata-openbare-gegevens-over-water) | Openbaar hergebruik toegestaan door het waterschap. Meetpunten via ArcGIS; laatste meetwaarde en tijd op aanvraag uit de bijbehorende openbare brongrafiek. Grondwater is ongevalideerd; geen waarschuwing of voorspelling. |
| Wegafsluitingen, werkzaamheden, incidenten | [NDW](https://opendata.ndw.nu/) | CC0 1.0, vermelding gewaardeerd |
| Gemeten drukte op de weg (reistijden) | [NDW](https://opendata.ndw.nu/), van gemeente Eindhoven, provincie Noord-Brabant en Rijkswaterstaat | CC0 1.0, vermelding gewaardeerd. Vergeleken met de normaal verwachte reistijd van NDW; een paar seconden vertraging telt niet als drukte. De rijdende auto's op straat blijven gesimuleerd. |
| Bouwplannen (aangevraagde vergunningen) | [Gemeente Eindhoven](https://data.eindhoven.nl/explore/dataset/aangevraagde-vergunningen/) | Publiek domein. Alleen gemeente Eindhoven en alleen grotere werken; zonder adres, en zonder omschrijving als die een persoon of huisnummer kan bevatten. Of een vergunning is verleend, publiceert de gemeente niet. |
| Bouwplannen in de gemeenten rond Eindhoven | Omgevingsvergunningen in het [Gemeenteblad](https://zoek.officielebekendmakingen.nl/) van 20 gemeenten, via de SRU-zoekdienst van overheid.nl | Overheidspublicaties, geen auteursrecht (Auteurswet art. 11). Alleen grotere werken, geen losse woningen en geen huisvesting van arbeidsmigranten. Alleen het soort werk, het aantal woningen, de gemeente en het besluit; adres en tekst van de bekendmaking blijven weg, de link opent de bekendmaking zelf. |
| Bouwplaatsen voor woningen | [BAG](https://api.pdok.nl/kadaster/bag/ogc/v2) van het Kadaster, via PDOK: panden met status "Bouwvergunning verleend" of "Bouw gestart" | CC0. Per project vanaf 2 woningen, alleen als de vergunningen het project nog niet tonen. Zonder adres op de kaart; de link opent het pand in de BAG-viewer. Winkels en kantoren in een gemengd pand tellen mee, dus dan staat er "ongeveer". |
| Ruimtelijke plannen voor woningen | Omgevings- en bestemmingsplannen in het [Gemeenteblad](https://zoek.officielebekendmakingen.nl/) van 21 gemeenten, via de SRU-zoekdienst van overheid.nl | Overheidspublicaties, geen auteursrecht (Auteurswet art. 11). Alleen plannen vanaf 10 woningen van de laatste twee jaar. Het aantal woningen is met regels uit de tekst gelezen en kan fout zijn. Huisnummers zijn uit de naam gehaald. |
| Evenementen met een vergunning, en de naam bij wegafsluitingen voor een evenement | Evenementenvergunningen in het [Gemeenteblad](https://zoek.officielebekendmakingen.nl/) van de gemeenten rond Eindhoven, via de SRU-zoekdienst van overheid.nl | Overheidspublicaties, geen auteursrecht (Auteurswet art. 11). Alleen naam, gemeente en dagen; het adres uit de titel blijft weg. Meierijstad publiceert ze meestal als omgevingsvergunning en wordt niet gelezen. |
| What's on, handmatige invoer | Uitjes in Eindhoven, Helmond en Oirschot (met de dorpen) die iemand zelf heeft nagekeken, als JSON of CSV in `cities/eindhoven/whatson/` of `WHATSON_DIR` (zie [whatson/README.md](whatson/README.md)) | Alleen feiten (titel, tijd, plaats, prijs) met een link naar de originele bron; geen teksten of foto's overnemen. Adressen worden geocodeerd met de [PDOK Locatieserver](https://www.pdok.nl/introductie/-/article/pdok-locatieserver-1) (BAG, CC0) en gekoppeld aan CBS-wijken en -buurten. Een vergunningsaanvraag telt niet als bevestigd uitje en komt hier niet in. |
| What's on, verleende evenementenvergunningen | Dezelfde Gemeenteblad-vergunningen als hierboven, voor zover de gemeente Eindhoven, Helmond of Oirschot ze verleende en er data in staan | Overheidspublicaties, geen auteursrecht. Automatisch, elk uur; zonder tijden, prijs of programma, en zo getoond. Aanvragen blijven weg. |
| What's on, aanvulling (alleen met `TICKETMASTER_API_KEY`) | [Ticketmaster Discovery API](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/), elke 6 uur | Gratis sleutel; volgens de voorwaarden mag je de gegevens alleen een redelijke tijd bewaren en moet je naar Ticketmaster linken. Alleen kaartverkoop via Ticketmaster, dus geen vervanging van de lokale agenda's. |
| Militaire oefeningen | Besluiten van de Militaire Luchtvaart Autoriteit in de [Staatscourant](https://zoek.officielebekendmakingen.nl/), via de SRU-zoekdienst van overheid.nl | Overheidspublicaties, geen auteursrecht (Auteurswet art. 11). Alleen aangekondigde gebieden en tijden; routinetraining boven de Oirschotse Heide (laagvlieggebied GLV 5) wordt niet aangekondigd en staat er als vast gebied. Militaire toestellen zelf blijven verborgen. |
| Dronezones (CTR's en andere luchtruimgebieden) | Luchtruimgegevens van [LVNL](https://geoportaal.lvnl.nl/maps/f70d761a86654aea8a7f1764c83d183a) (Airspaces_data), elke dag opgehaald | CC BY 4.0, vermelding "Air Traffic Control the Netherlands". Alleen de buitengrenzen zoals in de eAIP; geen NOTAM's. Individuele drone-ontheffingen zijn geen open data (ILT en Defensie publiceren ze niet). De PDOK-set "Drone no-fly zones" is op 30-6-2026 door LVNL uit productie genomen. DJI FlySafe heeft geen open licentie of openbare API en wordt niet gebruikt. |
| Vliegtuigen | [adsb.fi](https://adsb.fi/) | Alleen persoonlijk, niet-commercieel gebruik, met vermelding en link |
| Vliegtuigen (reserve, met sleutel) | [adsb.lol](https://adsb.lol/) | ODbL 1.0 |
| Weer | [Open-Meteo](https://open-meteo.com/) | CC BY 4.0; de gratis API is alleen voor niet-commercieel gebruik |
| Regen per plek (alleen met `KNMI_API_KEY`) | [KNMI](https://www.knmi.nl/), neerslagradar, dataset [nl_rdr_data_rtcor_5m](https://dataplatform.knmi.nl/dataset/nl-rdr-data-rtcor-5m-1-0) (met regenmeters gecorrigeerde 5-minutensommen, 1 km, elke 5 minuten) | CC BY 4.0. Verschillen kleiner dan ongeveer een kilometer zitten niet in de data |
| Gemeten weer (alleen met `KNMI_API_KEY`) | [KNMI](https://www.knmi.nl/), weerstation Eindhoven Airport en de stations eromheen, dataset [10-minute-in-situ-meteorological-observations](https://dataplatform.knmi.nl/dataset/10-minute-in-situ-meteorological-observations-1-0) | CC BY 4.0. Wat het station niet meet, komt van Open-Meteo |
| Weerwaarschuwingen (alleen met `KNMI_API_KEY`) | [KNMI](https://www.knmi.nl/nederland-nu/weer/waarschuwingen), dataset [KNMI-public-weather-warnings](https://dataplatform.knmi.nl/dataset/knmi-public-weather-warnings-1-0) op het KNMI Data Platform | CC BY 4.0, geen gebruiksbeperkingen. Een gratis sleutel van het Data Platform is nodig; de openbare anonieme sleutel mag ook, maar wordt door iedereen gedeeld en zat op 10-12-2026 steeds aan zijn limiet |
| Luchtkwaliteit, meetstations | [Luchtmeetnet](https://www.luchtmeetnet.nl/) (RIVM, provincies, GGD'en): Eindhoven-Genovevalaan, Eindhoven-Noordbrabantlaan, Veldhoven-Europalaan | Open data van de overheid, zonder sleutel; fair use, hoogstens 100 verzoeken per 5 minuten |
| Luchtkwaliteit, regionale sensoren | Innovatief Luchtmeetnet Zuidoost-Brabant (ILM2, TNO en de gemeenten, voortgekomen uit het AiREAS-initiatief), via [data.eindhoven.nl](https://data.eindhoven.nl/explore/dataset/real-time-fijnstof-monitoring/) | CC BY-SA 4.0, uitgever TNO, vermelding [ilm2.site.dustmonitoring.nl](https://ilm2.site.dustmonitoring.nl/). Indicatieve sensoren, minder nauwkeurig dan de meetstations |
| Deelfietsen en -scooters | [Dashboard Deelmobiliteit](https://dashboarddeelmobiliteit.nl/) (CROW en ruim 30 overheden), uit de feeds van de aanbieders (in Eindhoven Dott en Felyx) | Open API zonder sleutel; geen licentie vermeld. Getoond als aantallen per vak van ongeveer 250 m. Deelauto's blijven weg: SnappCar is van particulieren en staat bij hun huis |
| Schepen | [Open Waters AIS](https://openwaters.io/ais) | Gratis voor persoonlijk gebruik; commercieel na afspraak. Niet voor navigatie. |
| Satellieten en hemel | CelesTrak, NASA JPL | Publiek |
| Aardbevingen | USGS | Publiek domein |
| Vogelwaarnemingen (alleen met `EBIRD_API_KEY`) | [eBird](https://ebird.org/), Cornell Lab of Ornithology | Voorwaarden van de eBird API: niet-commercieel, met vermelding en link |
| Waarnemingen van dieren en planten | [iNaturalist](https://www.inaturalist.org/) | Licentie van elke waarnemer; alleen feiten en links worden getoond |

## Niet gebruikt

P2000-meldingen (Alarmeringen.nl, Livep2000, AlarmeringDroid, 112meldingen, P2000-online en een P2000-API op RapidAPI)
staan in de registry als `restricted`: hun voorwaarden of toegang laten dit gebruik niet toe. Uber ook: Uber publiceert geen
open gegevens (Uber Movement stopte in 2023, de API's zijn alleen voor partners en geven geen posities van auto's), en heeft
geen deelfietsen of -scooters in Eindhoven.
Brugopeningen van NDW zijn bekeken en afgewezen.

De uitagenda's van [This is Eindhoven](https://www.thisiseindhoven.com/) (Stichting Eindhoven365),
[Visit Helmond](https://www.visithelmond.nl/) (Helmond Marketing), [Visit Oirschot](https://www.visitoirschot.nl/) en
[VisitBrabant](https://www.visitbrabant.com/) (Brabant Partners) worden niet gelezen (onderzocht 12-12-2026). Geen van de vier
heeft een open feed of licentie: This is Eindhoven en VisitBrabant verbieden kopiëren en openbaar maken zonder schriftelijke
toestemming, het dataplatform van VisitBrabant is alleen voor partners, Visit Helmond werkt met afspraken met partners en
Visit Oirschot noemt geen voorwaarden (dus geldt het auteursrecht). De What's on-laag linkt naar hun agenda's; wat erop
staat kan met de hand worden ingevoerd. De evenementenkalender van de gemeente Helmond bevat aanmeldingen, geen
vergunningen, en telt dus ook niet als bevestigd uitje. De laag is daarom nooit een volledige agenda.

## Tour Van Gogh in Nuenen

De acht schilderijen zijn rechtenvrij en worden door de server opgehaald bij Wikimedia Commons; de teksten zijn zelf geschreven, naar
gegevens van het [Van Gogh Museum](https://www.vangoghmuseum.nl/) en [Van Gogh Village Nuenen](https://www.vangoghvillagenuenen.nl/).
Zie [ERFGOED.md](ERFGOED.md).

## Commercieel of niet

De site noemt zijn maker als persoon, zonder reclame of abonnementen, zodat het een persoonlijk, niet-commercieel project
blijft (besluit Jan, 10-12-2026: "niet made by vddungenconsultancy maar Jan van den Dungen"). `AIRCRAFT_PROVIDER` in
[deploy/stack.yml](deploy/stack.yml) staat sinds 12-12-2026 standaard op `adsb.fi` (keuze Jan: ook privé-, zaken- en
militaire toestellen; adsb.lol met sleutel als reserve). Komt er ooit reclame of promotie op de site, dan horen bij het
weer (Open-Meteo) en de schepen (Open Waters) een betaald abonnement of een afspraak, of gaan die bronnen uit met
`DISABLE_ADAPTERS`, en moet `AIRCRAFT_PROVIDER` terug naar `adsb.lol`: de gratis toegang van die drie is alleen voor
niet-commercieel gebruik.

Militaire toestellen worden getoond (`air.military` in city.json; Jan, 12-12-2026: "als die openbaar zijn dan vind ik het
kunnen"). Het zijn openbare ADS-B-signalen. Toestellen met de vlag PIA of LADD, overheids- en traumahelikopters blijven verborgen.
De weerwaarschuwingen (KNMI, CC BY 4.0), de luchtkwaliteit (Luchtmeetnet; ILM2 onder CC BY-SA 4.0, dus naamsvermelding en
gelijk delen van bewerkte gegevens) en de deelvoertuigen (Dashboard Deelmobiliteit) kennen geen verbod op commercieel gebruik.

Living Eindhoven is een onafhankelijk, niet-commercieel side hobby project en niet verbonden aan of goedgekeurd door de gemeenten, NS, Hermes,
Arriva, Bravo of een gegevensleverancier. Namen en merken zijn van hun eigenaren.
