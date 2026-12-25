# Erfgoedtours

## Philips-erfgoed

In **Layers → Erfgoed → Philips-erfgoed** staan drie aanklikbare monumenten. In **Places → Tours** staat een korte 3D-tour van de Lichttoren via de Witte Dame naar het Klokgebouw. De getekende verbinding is schematisch; het is geen wandelroute.

De bron is de [Rijksdienst voor het Cultureel Erfgoed](https://www.cultureelerfgoed.nl/onderwerpen/r/rijksmonumentenregister/rijksmonumenten-kaartlagen). De geselecteerde WGS84-punten komen uit de WFS-laag `openbaar:rijksmonumentpunten` voor de registernummers 518717, 518718 en 518769. De details verwijzen naar de individuele registervermeldingen. De teksten zijn voor deze kaart geschreven; er zijn geen opnamen of foto's hergebruikt.

De selectie zit in `static/tours/tours.json`; dezelfde records leveren ook de kaartpinnen. Geen externe feed, sleutels of nieuwe tegels nodig. Dit is geen volledige monumentenkaart.

## Van Gogh in Nuenen

**Places → Tours → Van Gogh in Nuenen** vliegt langs acht plekken in en rond Nuenen die Vincent van Gogh tussen 1883 en 1885 schilderde: de pastorie, het kerkje, de oude toren, de plek van de aardappeleters, de populierenlaan en de watermolens van Opwetten, Kollen en Gennep. Het schilderij staat in het paneel naast de plek van nu; een klik erop opent het groot.

- De schilderijen zijn rechtenvrij en komen van Wikimedia Commons. Ze zitten niet in de repo: de server haalt ze op en geeft ze door via `/city/tours/img/van-gogh-nuenen/<stop>.jpg`. Is Commons niet bereikbaar, dan toont de tour alleen de tekst. De eigenaar van elk werk staat onder de tekst.
- De teksten zijn voor deze kaart geschreven, naar gegevens van het Van Gogh Museum en Van Gogh Village Nuenen. Elke stop verwijst naar de pagina over die plek.
- De oude toren bestaat niet meer; daar wijst de tour de plek aan. Dat de populierenlaan bij de Broekdijk lag, is de lezing van Van Gogh Village Nuenen. Over het jaar van de watermolen van Opwetten verschillen de bronnen.
- `v` bij een stop zegt hoe de camera kijkt: `dist` (meters), `az` (graden) en `tilt` (graden).
