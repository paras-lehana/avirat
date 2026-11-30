# BUILD 2036 numbers: every figure Avirat quotes, with its source (checked 30 Nov 2026)

> Rule: a number appears in the app, deck or impact case only if it is listed here. "Verified" means the figure was
> found in the primary source or in two independent reports quoting it; "Secondary" means one secondary report, used
> only with that word attached; our own assumptions are marked **Assumption** and are editable in the app.

## India and the market

| # | Figure | Source (date) | Status | Used where |
|---|---|---|---|---|
| N1 | **8.7 crore** MSMEs registered on the Udyam Portal + Udyam Assist Platform (as on June 2026); **7.3 crore** by 17 Dec 2025 | PIB backgrounder, Ministry of MSME, June 2026 — https://pib.gov.in/PressReleasePage.aspx?PRID=2278107 ; Ministry of MSME year-end review 2025 — https://www.aviation-defence-universe.com/year-end-review-2025-ministry-of-micro-small-medium-enterprises/ | Verified | Impact page, deck slide 2 |
| N2 | MSMEs = **35.4 % of manufacturing output**, **48.58 % of exports**, **31.1 % of GDP** (Economic Survey 2025-26 data) | PIB backgrounder (as N1); Economic Survey 2025-26 coverage — https://ianslive.in/msmes-account-for-nearly-half-of-indias-exports-economic-survey--20260129153253 | Verified | Impact page, deck |
| N3 | National Manufacturing Mission (Union Budget 2025-26) aims to raise manufacturing to **25 % of GDP by 2035** | PIB factsheet — https://www.pib.gov.in/FactsheetDetails.aspx?Id=149250 ; NITI Aayog, *Reimagining Manufacturing* (Oct 2025) — https://niti.gov.in/sites/default/files/2025-10/Reimagining_Manufacturing_Indias_Roadmap_to_Global_Leadership_in_Advanced_Manufacturing.pdf | Verified (target year varies by older document; 2035 is the current official framing) | Deck "why now" |
| N4 | Indian auto-component industry turnover **₹7.60 lakh crore in FY2025-26** (+12.7 %); **₹6.73 lakh crore in FY2024-25** | ACMA annual review, via Autocar Pro — https://www.autocarpro.in/news/acma-indian-auto-component-industry-grows-127-percent-to-inr-76-lakh-crore-in-fy26-133454 ; FY25: https://www.autocarpro.in/news/indias-auto-component-industry-grows-96-in-fy25-nearly-doubles-in-five-years-127398 | Verified (ACMA figures, two outlets) | Impact page, deck |
| N5 | Pithampur auto cluster (Indore region, MP): **120+ large units and 450 small and medium units** | Invest India, Madhya Pradesh automobile page — https://www.investindia.gov.in/state/madhya-pradesh/automobile-incentives ; Hindustan Times feature (Jan 2023) | Verified (area figures conflict; unit count agrees) | Pithampur plant, go-to-market |
| N6 | India installed **9,120 industrial robots in 2024** (+7 %), sixth-largest market in the world | IFR press release, 25 Sep 2025 — https://ifr.org/downloads/press_docs/2025-09-25-IFR_press_release_India_in_English.pdf ; Tribune India | Verified | Robotics slide |
| N7 | Global average robot density in manufacturing: **177 robots per 10,000 employees (2024)** | IFR World Robotics 2025 executive summary — https://ifr.org/img/worldrobotics/Executive_Summary_WR_2025_Industrial_Robots.pdf | Verified. India's own density: no verified 2024 figure (IBEF quotes 7 per 10,000 for 2021) — **not used** | Robotics slide |
| N8 | Indian MSMEs use about **50 Mtoe of energy a year, about 25 % of industry's energy** | OECD, Clean Energy Finance and Investment Roadmap of India, MSME chapter — https://oecd.org/en/publications/clean-energy-finance-and-investment-roadmap-of-india_21b6e411-en/full-report/component-6.html | Verified (from docs/research/01) | Impact page (energy) |
| N9 | Indian grid emission factor **0.727 t CO2/MWh** (weighted average, FY2023-24) | CEA CO2 Baseline Database v20.0 — https://cea.nic.in/wp-content/uploads/2021/03/User_Guide_Version_20.0.pdf ; Saur Energy | Verified via two secondary listings (the simulator uses 0.71, the older value) | CO2e in calculator |

## Cost of problems and what fixing them is worth

| # | Figure | Source | Status | Used where |
|---|---|---|---|---|
| C1 | A large plant loses about **27 hours a month** to unplanned downtime (25 incidents); an hour costs about **$2.3 M in large automotive plants** | Siemens/Senseye, *True Cost of Downtime 2024* — https://assets.new.siemens.com/siemens/assets/api/uuid:1b43afb5-2d07-47f7-9eb7-893fe7d0bc59/TCOD-2024_original.pdf | Verified (survey of large plants) | Default downtime hours; deck problem slide |
| C2 | Vendor deployments report **up to 50 % less unplanned downtime**, 40 % lower maintenance cost | Same report (Senseye case results) | Vendor best case — only as "vendors report up to" | Upper bound shown next to our 30 % default |
| C3 | Digitally enabled reliability: **+5 to 15 % asset availability**, **−18 to 25 % maintenance cost** | McKinsey, *Digitally enabled reliability: beyond predictive maintenance* — https://www.mckinsey.com/capabilities/operations/our-insights/digitally-enabled-reliability-beyond-predictive-maintenance | Verified (McKinsey page) | Calculator note |
| C4 | Compressed-air leaks can waste **20–30 % of a compressor's output**; well-run systems keep leaks under 10 % | US DOE Compressed Air Tip Sheet #3 / Fact Sheet #7 (Compressed Air Challenge, 2026 update) — https://www.compressedairchallenge.org/data/sites/1/media/library/factsheets2026/fact-sheet-7-compressed-air-system-leaks_updated2026.pdf | Verified | Energy default, CMP-901 story |
| C5 | AI visual inspection roughly **halves defect rates** at leading sites | McKinsey 2024 manufacturing work as quoted by Inzonex (secondary) | Secondary — said as "reports suggest"; our default is a more cautious 20 % scrap cut | Calculator note |

## Our assumptions (editable in the app, defaults for a 40-machine auto-component supplier)

| Assumption | Default | Why |
|---|---|---|
| Unplanned downtime | 27 h / month | Siemens average (C1); MSMEs often worse |
| Contribution lost per downtime hour | ₹48,000 | Our simulated Cylinder Head Line ($545/h × ₹88) |
| Monthly revenue | ₹4 crore | A tier-2 auto-component supplier with ~40 machines |
| Scrap rate today | 2.5 % | Typical MSME machining; the plant enters its own |
| Cost of a scrapped part | 70 % of its price | Material + machine time already spent |
| Energy bill | ₹25 lakh / month | ~3 GWh a year at ~₹8/kWh |
| Expedited freight and late-delivery penalties | ₹3 lakh / month | Air/express shipments to save OTIF scores |
| Unplanned downtime avoided | 30 % | Below vendor "up to 50 %" (C2), consistent with McKinsey availability gains (C3) |
| Scrap avoided | 20 % | Half of what reports suggest for AI inspection (C5) |
| Energy saved | 5 % | Leaks + worn machines; leaks alone can be 20–30 % of compressed air (C4) |
| Expedited freight avoided | 40 % | Fewer late orders when the plan protects the order |
| Price (Growth tier) | ₹2,400 per machine or robot per month | ~₹80/machine/day; less than one scrapped cylinder head a week |
| Setup | ₹15,000 per machine | Retrofit vibration/current sensor kit + share of an edge gateway |
