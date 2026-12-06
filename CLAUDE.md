# CLAUDE.md – Elpriser

Statisk webbapp för historiska svenska elpriser (SE1–SE4) från ENTSO-E. Håll filen uppdaterad när du lägger till
mått, källor eller fattar arkitekturbeslut.

## Principer
1. **Officiella primärkällor**: ENTSO-E Transparency Platform (priser, last), Svenska kraftnät/Mimer och eSett
   (schablonprofil, schablonavräkningspriser) och Riksbanken (växelkurs).
2. **Ingen data i komponenter.** All data kommer från `src/data/monthly.json`, genererad av `scripts/fetch-data.ts`.
3. **Öppen bearbetning.** Metoden beskrivs i `meta.notes` i datafilen och visas på sidan. Ändrar du beräkningen –
   uppdatera noterna och testerna.
4. **Token aldrig i webbläsaren eller i git.** Hämtning sker i skript (lokalt/GitHub Actions) med `ENTSOE_TOKEN`.
5. **Svenskt UI**, `sv-SE`-format (`src/lib/format.ts`). Färg per elområde är fast (SE1–SE4 = kategorislot 1–4,
   validerad för färgblindhet); streckad = aritmetiskt, heldragen = lastvägt, prickad = schablonprofilvägt, svarta
   punkter = användarens faktura. Högst 8 linjer (`MAX_SERIES`; knapparna spärras). Aldrig dubbla y-axlar.
6. **Fakturapriser stannar i webbläsaren** (localStorage, `src/lib/invoice.ts`) – aldrig i URL:en eller till någon server.

## Kommandon
```bash
npm run dev | npm test | npm run check | npm run build
ENTSOE_TOKEN=… npm run fetch:data [-- --all | --from 2024-01]
```
I Claude Code-molnmiljön injicerar proxyn token: `ENTSOE_TOKEN=proxy-injected NODE_USE_ENV_PROXY=1 npm run fetch:data`.
Miljön `sweden-stats` släpper igenom `web-api.tp.entsoe.eu` och `api.riksbank.se`.

## Arkitektur
- Vite + React 19 + ECharts 6 (SVG). Data importeras som JSON vid build.
- `scripts/lib/entsoe.ts` – URL:er, XML-tolkning (`parsePeriods`), utläggning på kvartsrutnät (`toSlots`).
  curveType A03: utelämnade positioner = föregående värde. Vid överlapp vinner finaste upplösningen.
- `scripts/lib/aggregate.ts` – månadsmedel (aritmetiskt, volymvägt, öre/kWh med dagskurs per leveransdygn).
- `scripts/lib/profiles.ts` – schablonprofil (Mimer t.o.m. 2023-10, eSett EXP18 därefter) och officiella
  schablonavräkningspriser (Mimer SEK, eSett EXP17 EUR/SEK). `fetch-data.ts` stoppar om det schablonprofilvägda
  medlet avviker > 1 % från eSett (varning > 0,2 %), varnar > 3 % mot Mimer (annan växelkurs).
- `src/components/InvoiceComparison.tsx` – fakturajämförelse: faktura exkl. moms − schablonprofilvägt spotpris.
- `scripts/lib/riksbank.ts` – EUR/SEK, senaste bankdags kurs för helgdagar.
- `src/lib/time.ts` – svensk tid (månader och dygn räknas i Europe/Stockholm).
- `src/lib/prices.ts` – konsumentpris `(spot + påslag) × 1,25`.

## Egenheter i källorna
- ENTSO-E tar ~10 s per anrop oavsett längd → hämta ett år per anrop (API:ets max), inte en månad.
- Priser: timupplösning t.o.m. 30 sep 2025, kvartar (PT15M) från 1 okt 2025. Last: kvartar i senare år.
- "Inga data" kommer som `Acknowledgement_MarketDocument` med kod 999 → `NoDataError`.
- **Mimer:** tider i svensk normaltid (UTC+1) året runt, timmens början (fastställt via korrelation mot ENTSO-E-last).
  CSV med `;` och decimalkomma. Profil i kWh (negativ). `periodTo` är inklusive dygn. Ett år per anrop går bra.
- **eSett EXP17/EXP18** saknas i OpenAPI-specen (sökvägar från opendata.esett.com). Parametern heter `mba` (inte
  `mbas`). EXP17 `timestamp` = månadsstart i normaltid. EXP17 ger ett preliminärt löpande pris för pågående månad –
  sparas inte. Fem månader (t.ex. SE4 2024-07) avviker 0,2–0,4 % utan avvikande kvartar – troligen reviderad profil.
- eSetts register (EXP04, kräver `mba`) visar vilka nätområden en elhandlare är aktiv i.
- Lastluckor i källan (t.ex. 12–13 dec 2015) → `loadCoverage` < 1; volymvägt medel bygger då på kvartarna med last.

## Status
| Vy | Innehåll |
|---|---|
| Månadsmedel | SE1–SE4, aritmetiskt, lastvägt, schablonprofilvägt (+ officiellt schablonavräkningspris i tabellen), moms och påslag, tabell, CSV, 2015-01 → |
| Fakturajämförelse | användarens månadspriser mot schablonprofilvägt spot; skillnad, "övrigt" efter påslag, CSV |

**Nästa steg (förslag):** "Min förbrukning" (egen tim-/kvartsdata → eget volymvägt pris), årsmedel, dygns-/timprofil, profilkostnad (volymvägt − aritmetiskt) som eget diagram,
jämförelse med grannområden.
