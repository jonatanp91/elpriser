# Elpriser

Utforska historiska elpriser (day-ahead/spot) i Sveriges elområden SE1–SE4 från januari 2015:

- **Aritmetiskt månadsmedel** – medelvärdet av alla tim-/kvartspriser i månaden.
- **Lastvägt månadsmedel** – Σ(pris × last) / Σ(last), vägt med elområdets faktiska totala last.
- **Schablonprofilvägt månadsmedel** – vägt med schablonavräkningens förbrukningsprofil (hushåll och små företag
  utan timavräkning). Motsvarar Svenska kraftnäts/eSetts schablonavräkningspris och kontrolleras mot det.
- **Jämför med din faktura** – mata in elhandlarens månadspriser; appen visar vad som tas ut utöver det
  schablonprofilvägda spotpriset. Sparas bara i webbläsaren.
- **Moms (25 %)** och **elhandlarens påslag** (öre/kWh exkl. moms) kan läggas på: `(spot + påslag) × 1,25`.

Priser i öre/kWh, omräknade från EUR/MWh med Riksbankens dagliga EUR/SEK-kurs. Diagram med periodreglage,
tabell och CSV-nedladdning. Urvalet sparas i URL:en (`?omr=SE3,SE4&matt=a,v&moms=1&paslag=4,5`), så en vy kan delas.

## Källor

| Data | Källa | API |
|---|---|---|
| Day-ahead-priser (12.1.D) | ENTSO-E Transparency Platform | `documentType=A44` |
| Faktisk total last (6.1.A) | ENTSO-E Transparency Platform | `documentType=A65&processType=A16` |
| Schablonprofil, schablonavräkningspris t.o.m. okt 2023 | Svenska kraftnät, Mimer | `ConsumptionProfile`, `ProfileSettlementPrice` |
| Schablonprofil, schablonavräkningspris fr.o.m. nov 2023 | eSett Open Data | `EXP18/LoadProfile`, `EXP17/ReconciliationPrices` |
| EUR/SEK | Sveriges riksbank (SWEA) | `SEKEURPMI` |

## Kom igång

```bash
npm install
npm run dev                         # http://localhost:5173
ENTSOE_TOKEN=<din token> npm run fetch:data            # uppdatera (senaste 3 mån + saknade)
ENTSOE_TOKEN=<din token> npm run fetch:data -- --all   # hämta om all historik (~5 min)
npm test && npm run build
```

En ENTSO-E-token får du genom att registrera ett konto på transparency.entsoe.eu och begära
"Restful API access" (se ENTSO-E:s egna instruktioner). Tokenen skickas i headern `SECURITY_TOKEN`.

## Publicering

- `.github/workflows/deploy.yml` publicerar på GitHub Pages vid push till `main`
  (Settings → Pages → Source: "GitHub Actions").
- `.github/workflows/data-update.yml` hämtar ny data varje dygn och checkar in den. Kräver hemligheten
  `ENTSOE_TOKEN` (Settings → Secrets and variables → Actions).
