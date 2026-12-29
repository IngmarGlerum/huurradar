# Bronnen

Onderzocht in oktober 2026 vanuit een cloudomgeving (datacenter-IP). Resultaten vanaf de Google
Cloud-VM kunnen afwijken; draai daarvoor het probe-script.

## Amsterdam DAK (`amsterdam.mijndak.nl`), voorheen WoningNet Stadsregio Amsterdam

**Bereikbaar, met een interne JSON-API. Geen inlog nodig.**

De site is een OutSystems Reactive-app. Het volledige aanbod voor niet-ingelogde bezoekers komt uit één
verzoek. Werkt ook vanaf de Google Cloud-VM (getest).

```
POST https://amsterdam.mijndak.nl/screenservices/DAKWP/Overzicht/Woningaanbod/DataActionHaalUitgelogdAanbod
Content-Type: application/json; charset=UTF-8
X-CSRFToken: T6C+9iB49TLra4jEsMeSckDMNhQ=     (vaste anonieme OutSystems-waarde)
```

- De body is de schermstatus van OutSystems; het sjabloon staat in
  [`probe/dak-aanbod-request.json`](../probe/dak-aanbod-request.json).
- `versionInfo.moduleVersion` = `manifest.versionToken` uit `GET /moduleservices/moduleinfo`. Dat
  verandert bij elke update van de site, dus haal het bij elke start (en na
  `hasModuleVersionChanged: true`) opnieuw op.
- `versionInfo.apiVersion` (`7VY+7u8+RlC1gUalF+dr8Q`) staat in `/scripts/DAKWP.Overzicht.Woningaanbod.mvc.js`.
  Geeft de server `hasApiVersionChanged: true`, dan is de API gewijzigd en moet de adapter worden
  bijgewerkt. Daarop alarmeren.
- **Valkuil:** `clientVariables.SamenwerkingsverbandId` moet `"2"` zijn (code `SRA`, Stadsregio
  Amsterdam). Met de standaardwaarde `"0"` komt er een lege lijst terug, zonder foutmelding.
- Eén verzoek geeft het hele aanbod (152 woningen bij de test), dus paginering is niet nodig.

### Velden per publicatie (`data.PublicatieLijst.List[]`)

| Veld | Betekenis |
|---|---|
| `Id` | publicatie-ID (uniek) |
| `PublicatieDatum`, `EinddatumTijd` | begin en einde van de reactietermijn (UTC) |
| `PublicatieModel` | `Aanbodmodel` (inschrijfduur), `Lotingmodel`, `Vrije sector` (o.a. middenhuur) |
| `PublicatieLabel` | bijv. `Middenhuur`, `Voorrang kleine(re) huishoudens` |
| `ContractVorm` | `Onbepaalde tijd contract`, `Jongerencontract`, `Flexcontract` |
| `Adres.*` | straat, huisnummer, postcode, woonplaats, wijk |
| `Eenheid.NettoHuur`, `Eenheid.Brutohuur` | huur |
| `Eenheid.WoonVertrekkenTotOpp`, `Eenheid.AantalKamers` | m², kamers |
| `Eenheid.EnergieLabel`, `Eenheid.Eigenaar`, `Eenheid.Doelgroep` | energielabel, corporatie, doelgroep |
| `Eenheid.Lengtegraad`, `Eenheid.Breedtegraad` | coördinaten |
| `IsCluster`, `Cluster.*` | projecten met meerdere woningen |
| `AantalReactiesOpPublicatie` | altijd `0` als je niet bent ingelogd |

### Reactielimieten (kennisbank DAK, november 2026)

Per moment maximaal 2 actuele reacties op sociale huur (Aanbodmodel), 2 op lotingwoningen en 4 op vrije
sector; parkeerplaatsen onbeperkt. "Actueel" = reactietermijn loopt nog. Wie eerste kandidaat is en papieren
moet inleveren, kan tijdelijk niet reageren (aanbiedingsblokkade). Een limiet per gemeente bestaat niet.

### Publicatieritme

Bij de test was **147 van de 152** publicaties gepubliceerd om **00:01 Nederlandse tijd**, op werkdagen,
met een reactietermijn van meestal 7 dagen.

- **Sociale huur** (`Aanbodmodel`, `Lotingmodel`): volgorde op inschrijfduur of loting, snelheid
  maakt niet uit. Elk uur checken is genoeg.
- **Middenhuur / vrije sector**: volgens Lieven de Key worden kandidaten gesorteerd op voorrangsregels
  en **reactietijd**, en worden de eerste tien uitgenodigd. Dus: om 00:01 een melding sturen telt.
- **Schema:** elke minuut tussen 00:00 en 00:15, verder elk uur.

## DAK regio Utrecht (`utrecht.mijndak.nl`)

**Hetzelfde systeem als DAK Amsterdam**; dezelfde adapter met `SamenwerkingsverbandId` `"1"`, code `UTR`
(naam "Regio Utrecht").

- Bij de test (dec 2026): 63 woningen in één verzoek, 55 Aanbodmodel, 5 Lotingmodel, 3 Vrije sector.
  Plaatsen o.a. Utrecht, Vianen, Zeist, Houten, Oudewater. Verhuurders o.a. BO-EX, Woonin, LEKSTEDEwonen,
  Portaal, Woongroen, De Woningraat, SSH.
- **Middenhuur staat uit** op DAK Utrecht (`IsMiddenhuurActief: false`); de 3 vrije-sectorwoningen kostten
  €1.263 en meer.
- **Publicatie:** ongeveer de helft om 00:01, de rest overdag (08:00–19:00). Schema: rond middernacht elke
  minuut, overdag elke 3 minuten, 's nachts elk kwartier.
- **Reactielimiet (kennisbank DAK Utrecht):** maximaal 2 reacties tegelijk, ongeacht de soort woning, zolang
  de einddatum van de advertentie niet is bereikt. Huurradar telt dit per regio mee.
- Middenhuur in Utrecht (gemeente, 2026): €932,93–€1.255,40, huisvestingsvergunning nodig bij nieuwbouw.

## Vesteda (`www.vesteda.com`)

**Bereikbaar, open JSON-API, geen inlog.** Grootste woningbelegger van Nederland.

```
POST https://www.vesteda.com/api/units/search/facet
Content-Type: application/json
{"filters":[0],"latitude":52.3675734,"longitude":4.9041389,"place":"Amsterdam",
 "placeObject":{"placeType":"1","name":"Amsterdam","latitude":"52.3675734","longitude":"4.9041389"},
 "placeType":1,"radius":15,"sorting":0,"priceFrom":0,"priceTo":9999,"language":"nl"}
```

- Woningen staan in `results.objects` (projecten in `results.complexes`, die gebruiken we niet).
- `status` (uit de JavaScript van de site): 1 = te huur, 2 = verhuurd, 3 = verhuurd onder voorbehoud,
  4 = gereserveerd. We nemen alleen status 1 mee.
- Velden: `id`, adres, `postalCode`, `priceUnformatted`, `size`, `numberOfBedRooms`, `onlyMiddleRent`,
  `onlySixtyFivePlus`, coördinaten, `url`.
- Bij de test (okt 2026): 89 woningen binnen 10 km, waarvan 27 te huur; 3 daarvan tot €1.250.

## MVGM (`ikwilhuren.nu`)

Ook voor Utrecht: `/aanbod/utrecht/` (bij de test 140 woningen, 38 te huur; 1 tot €1.250). Vesteda rond
Utrecht (straal 15 km): 10 te huur, geen tot €1.500. VB&T: 13 in de regio Utrecht, 2 tot €1.500.


**Bereikbaar, gewone HTML.** Grote vastgoedbeheerder, verhuurt voor meerdere beleggers.

- `GET https://ikwilhuren.nu/aanbod/amsterdam/?sort=aanbodDESC&page=N`: 10 woningen per pagina,
  nieuwste eerst, standaardstraal 10 km rond Amsterdam (266 woningen, 27 pagina's bij de test).
- Kaart: `.card-woning`; link `/object/<plaats>-<postcode>-<nr>-<straat>-<32 hex id>/`; status in het
  label met `.status-dot` ("Te huur", "Gereserveerd", "Verhuurd onder voorbehoud", "Verhuurd"); andere
  labels zijn extra's ("met berging", "55+"). Prijs `€ 1.733,- /mnd`, m², slaapkamers.
- Ondiepe check: elke run alleen pagina 1 (plus volgende pagina's zolang alles nieuw is); elke 6 uur een
  volledige ronde voor de offline-detectie.
- Afbeeldingen komen van `*.static.nbo.nl`: mogelijk een gedeeld platform.

## VB&T (`vbtverhuurmakelaars.nl`)

**Open JSON-API.** Verhuurt o.a. voor Amvest en Bouwinvest.

```
POST https://vbtverhuurmakelaars.nl/api/properties/search?type=purchase   (geeft toch huurwoningen)
Content-Type: application/json, Referer: https://vbtverhuurmakelaars.nl/woningen
{"limit":1000,"page":1,"filter":{"city":"","radius":0,"address":"","priceRental":{"min":0,"max":0},
 "availablefrom":"","surface":"","rooms":0,"typeCategory":""}}
```

- `houses[]`: `id`, `url`, `address.city/house` (geen postcode), `prices.rental.price/serviceCharges`,
  `plot` (m²), `rooms`, `status.name` (available, option, rentreserved, rentinuse), `attributes.type.category`
  ("other" = parkeerplaats), `usps` (bevat de inkomensgrens bij gereguleerde huur), `coordinate`.
- Bij de test: 365 woningen landelijk, 273 beschikbaar, 110 in de regio Amsterdam; 3 tot €1.250, 11 tot €1.500.

## Van der Linden (`www.vanderlinden.nl`)

**Eén HTML-pagina** met alle huurwoningen (`/woning-huren/`, 180 kaarten). Verhuurt o.a. voor Amvest.

- Kaart `.woninginfo`, link `a.blocklink` → `/huurwoning/<adres>-<plaats>/<id>/`; label `.fotolabel`
  (Direct/Binnenkort beschikbaar, Onder optie, Seniorenwoning, Belangstellendenlijst). Geen postcode.
- **Let op:** de site weigert verzoeken zonder `Accept: text/html` (verbinding verbroken) en gaf daarna
  tijdelijk HTTP 403. Valt de bron steeds uit, dan niet omzeilen maar laten vallen.

## Andere kandidaten (okt 2026)

| Kandidaat | Resultaat |
|---|---|
| MVA (`mva.nl`) | Gewone HTML, maar vrijwel alleen boven €2.000 |
| Makelaardij De Nederlanden (`mdn.nl`) | Alleen vanaf €3.600 |
| Inter Immo (`interimmo.nl`) | HTTP 403 |
| Ik zoek middenhuur (Achmea, `ikzoekmiddenhuur.nl`) | "Website not configured": lijkt offline |
| Amvest | Verhuurt niet zelf; via Van der Linden en VB&T (Amsterdam) |
| Wonen bij Bouwinvest | JSON-API; 15 beschikbaar in Amsterdam, 0 tot €1.250; deels ook via MVGM |
| NMG Wonen | HTML; 7 beschikbaar in Amsterdam, 0 tot €1.250 |
| Heimstaden | 1 woning in Amsterdam |
| Rebo | Bot-check (Vercel Security Checkpoint): niet bruikbaar |
| 123Wonen, PUUR, Amsterdam Wonen, Rotsvast | Niets in budget of geen Amsterdams aanbod |

## Pararius (`www.pararius.nl`)

**Geblokkeerd, ook vanaf de Google Cloud-VM:** HTTP 403 met een Cloudflare-challenge ("Even
geduld..."), ook in een headless browser.

Alternatief: de **e-mailmeldingen van Pararius zelf** gebruiken (zoekopdracht
opslaan, meldingen naar een aparte mailbox, de worker leest die via IMAP). De vertraging daarvan moet
nog worden gemeten.

## Huurwoningen.nl (`www.huurwoningen.nl`)

Zelfde beeld als Pararius: HTTP 403 met een Cloudflare-challenge, ook vanaf de VM.

## Funda

Bewust niet opgenomen: strenge botbescherming en juridische stappen tegen scrapers.

## Regels middenhuur Amsterdam (achtergrond)

- Sinds 1 juli 2025 is een **huisvestingsvergunning** nodig voor middenhuur bij particuliere
  verhuurders: huur ongeveer €900 tot €1.185 (prijspeil 2025), 144 tot 186 WWS-punten.
- Inkomensgrenzen voor middenhuur in 2026 volgens één bron: €70.149 (één persoon), €93.531 (twee of
  meer). Nog te bevestigen.
