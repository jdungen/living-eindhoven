# Philips-erfgoed

In **Layers → Erfgoed → Philips-erfgoed** staan drie aanklikbare monumenten. In **Places → Tours** staat een korte 3D-tour van de Lichttoren via de Witte Dame naar het Klokgebouw. De getekende verbinding is schematisch; het is geen wandelroute.

De bron is de [Rijksdienst voor het Cultureel Erfgoed](https://www.cultureelerfgoed.nl/onderwerpen/r/rijksmonumentenregister/rijksmonumenten-kaartlagen). De geselecteerde WGS84-punten komen uit de WFS-laag `openbaar:rijksmonumentpunten` voor de registernummers 518717, 518718 en 518769. De details verwijzen naar de individuele registervermeldingen. De teksten zijn voor deze kaart geschreven; er zijn geen opnamen of foto's hergebruikt.

De selectie zit in `static/tours/tours.json`; dezelfde records leveren ook de kaartpinnen. Geen externe feed, sleutels of nieuwe tegels nodig. Dit is geen volledige monumentenkaart.

# Verhalen bij gebouwen

Klik een gebouw aan en onder de BAG-gegevens staat wat de gemeente en Wikidata erover weten: monument, kunst uit de wederopbouw, rijksmonumentnummer en het Wikipedia-artikel. Dezelfde gegevens staan als lagen in **Lagen → Erfgoed**: Monumenten, Kunst uit de wederopbouw en Struikelstenen. Alleen de gemeente Eindhoven levert deze lijsten.

| Bestand | Bron | Licentie |
| --- | --- | --- |
| `static/stories/stories.json` | data.eindhoven.nl: `monumenten`, `wederopbouwkunst`, `struikelstenen-punt`; Wikidata | publiek domein; CC0 |
| `static/stories/wiki.json` | Wikidata: artikelnamen en plaatjes. De server haalt de tekst pas op als iemand een gebouw opent | CC0; Wikipedia CC BY-SA |

Opnieuw maken: `node cities/eindhoven/bake/fetch_wikidata.mjs <map>` en `CITY=eindhoven python3 cities/eindhoven/bake/stories.py <map>` (zie de kop van het script voor de downloads). Het gaat mee met de app; nieuwe tegels zijn niet nodig.

# Eindhoven door de tijd

De jarenschuif (**Time → The city in a year**) legt vanaf 2016 de luchtfoto van dat jaar op de grond en laat voor de jaren daarvoor zien wat er bebouwd was. `static/past/maps.json` noemt de luchtfoto's van Beeldmateriaal Nederland bij PDOK (CC BY 4.0), die de server per tegel doorgeeft. `static/past/growth.json` komt uit de Erfgoedkaart van de gemeente (publiek domein), met kaartjaren 1560, 1832, 1900, 1921, 1941, 1961, 1980 en 2012. Opnieuw maken: `CITY=eindhoven python3 cities/eindhoven/bake/past.py <map>`.
