# Overdracht: Living Eindhoven uitrollen op de NAS

Voor de Claude-sessie op de Mac mini (de brug). De cloudsessie die dit bouwde kan de NAS, Portainer en Cloudflare
niet bereiken; de Mac mini wel. Jan heeft om deze overdracht gevraagd. Vraag bij twijfel aan Jan, niet aan dit bestand.

## Wat het is

Een 3D-miniatuur van Eindhoven en Oirschot in de browser, een stad in de open-source engine Living Boston.

- Repo: https://github.com/jdungen/living-eindhoven (openbaar, fork van RealMithrandir/living-boston)
- Branch met de code: `claude/living-eindhoven`. Alles van de stad staat onder `cities/eindhoven/`.
- Branch met de kaarttegels: `city-tiles` (144 MB in twee delen, alleen data).
- Draait nu op de NAS als Portainer-stack `living-eindhoven`, op http://vddcnas25:8787. Portainer: http://vddcnas25:9000 (CE 2.45.4).
- Stackbestand: `cities/eindhoven/deploy/stack.yml`. De stack bouwt de image op de NAS zelf, de stap `tiles`
  haalt de tegels op en controleert de controlesom, daarna start `app`.

## Stand

De NAS draait nog de eerste versie (grijze blokken, tegels 4ebad4aa1e). In de repo staat de nieuwe versie klaar
(tegels 0ff67222b2), gemarkeerd met het bestand `cities/eindhoven/deploy/RELEASE`:

- echte dakvormen uit de 3D BAG (LoD2.2), materiaal per pand uit bouwjaar en gebruik
- jaartallen-schuif, laag met vergunde panden en panden in aanbouw
- geplande wegwerkzaamheden van het NDW
- echte treinposities van de NS, alleen als `NS_API_KEY` gezet is

In de cloud getest: productiebouw, tegels ophalen (vers en als update), server met alle lagen, 53 van 53 tests.
Niet getest: de Docker-build van deze versie op de NAS.

## Taak 1: opnieuw uitrollen

1. Zet op de stack `living-eindhoven` de omgevingsvariabele `NS_API_KEY`. De sleutel staat, als Jan dat gedaan heeft,
   in `~/.living-eindhoven-ns-key` op de Mac mini. Staat het bestand er niet: rol uit zonder sleutel (treinen rijden
   dan volgens dienstregeling) en meld dat. De sleutel hoort nergens anders: niet in de repo (die is openbaar),
   niet in een log, niet in een bericht.
2. Doe een pull en redeploy van de stack uit git, met opnieuw bouwen van de image.
3. Controleer:
   - container `tiles` eindigt met code 0; in de log staat `tiles 0ff67222b2 for eindhoven installed`
   - container `app` wordt healthy
   - `curl http://vddcnas25:8787/api/health` geeft `"ok":true`
   - `curl -s -o /dev/null -w '%{http_code}' http://vddcnas25:8787/city/years/meta.json` geeft 200
4. Mislukt de bouw of wordt `app` niet healthy: niet blijven proberen. Laat de stack met rust en meld de laatste
   logregels. De server gebruikte bij de start 657 MB; de limiet in het stackbestand staat op 2 GB.

Raak geen andere stacks of containers op de NAS aan.

## Taak 2: Cloudflare-tunnel

Jan wil de stad via Cloudflare bereikbaar maken. Dit is nog niet begonnen en het adres is nog niet gekozen.

- Vraag Jan eerst op welk adres het moet komen. Verzin geen domein.
- Draait er al een tunnel op het netwerk: voeg daar een hostnaam toe die naar `http://vddcnas25:8787` wijst.
  De stack hoeft dan niet te veranderen.
- Anders: maak een tunnel in Cloudflare (Zero Trust, Networks, Tunnels) met als doel `http://app:8787`, en zet op
  de stack `TUNNEL_TOKEN` en `COMPOSE_PROFILES=tunnel`. De stack heeft daarvoor al een dienst `tunnel`.
- Zet bij een openbaar adres ook `PUBLIC_URL=https://<adres>` en `AIRCRAFT_PROVIDER=adsb.lol`; de standaard
  vliegtuigbron is alleen voor persoonlijk gebruik. `TRUST_PROXY` staat al op `cloudflare`.
- In Cloudflare voor dat domein: Rocket Loader en Email obfuscation uit (ze voegen scripts toe die de pagina
  blokkeert), en een cacheregel voor paden die beginnen met `/city/`, `/assets/` of `/media/`. Zie `docs/DEPLOY.md`.
- De voorwaarden en limieten van de NS-API zijn alleen ingelogd in het NS API-portaal te lezen. Lees ze voordat
  de site openbaar gaat.

## Wat nog niet goed is

- Daken zijn grijs of bruin, geen rode pannen: dat vraagt één regel in de engine (`web/src/engine/buildings.ts`).
- De toren van de Sint-Petrusbasiliek heeft een platte bovenkant.
- Eén geschat bouwplan (Raiffeisenstraat 80) komt uit op 120 m en is waarschijnlijk te hoog.
- Catharinakerk, Evoluon, Lichttoren en Vesteda-toren zijn niet van dichtbij nagekeken.
- P2000 is niet gebouwd: geen van de zes bekeken bronnen staat dit gebruik toe (zie `cities/eindhoven/registry/`).
- De interface is Engels en toont Fahrenheit; dat zit in de engine.
- Geen KNMI-weerwaarschuwingen (vraagt een gratis sleutel).

## Opnieuw bouwen

`CITY=eindhoven npm run bake` bouwt de tegels (recept in `cities/eindhoven/bake.sh`, ongeveer 20 minuten met
downloads). Nieuwe tegels publiceren: `tools/pack-city.sh`, het tar-bestand met `split -b 70M -d -a 2` in delen op
de branch `city-tiles` zetten, en `CITY_PARTS` in `cities/eindhoven/tiles.env` bijwerken.
