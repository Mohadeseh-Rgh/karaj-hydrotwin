# Karaj HydroTwin

[**Management DSS (Q142–Q147)**](https://mohadeseh-rgh.github.io/karaj-hydrotwin/dt69/#dss) · [DT82](https://mohadeseh-rgh.github.io/karaj-hydrotwin/dt82/)

The DSS tab adds aggregate 2018–2025 one-day historical replay comparisons, adjustable cost-loss scenarios, validation-selected policies, advisory actions, and browser-only import of the private Q145_Q146_daily_DSS.csv. It does not provide live alerts or reservoir control; no raw discharge series or model weights are published.

[**Launch DT69 Dashboard**](https://mohadeseh-rgh.github.io/karaj-hydrotwin/dt69/) · [DT68](https://mohadeseh-rgh.github.io/karaj-hydrotwin/dt68/)

Explore the watershed upstream of Amir Kabir Dam, station coordinates and the approved frozen R11 research summaries. Karaj HydroTwin studies day-one through day-seven Sira streamflow and uncertainty. The day-seven Q95 threshold is 38.68 m³/s. Historical comparisons are exploratory. Risk-based acquisition remains the development reference.

DT69 displays dated research scenarios and validates selected files locally in the browser. The original dashboard includes the CSV and Excel templates.

## GitHub Pages

The Pages workflow publishes only the contents of the site directory. Set the repository's Pages source to GitHub Actions. The dashboard is a research prototype with no live telemetry or dam control.


### DT69 research dashboard

The released 13 December 2026 snapshot uses precomputed DT62 raw and fit-adjusted cases and the DT63 climatological analog. It displays archived R11 terminal-masking diagnostics separately. The 38.68 m³/s reference is statistical. The snapshot has no matching target-day observations and no verified NWP initialization time.

Use Data & Provenance to open the private DT69 ZIP, a station-daily CSV, or a WGS84 GeoJSON in the browser. The worker verifies schemas, dates, station keys, archive hashes, and ZIP size limits. ZIP imports enable daily observations, archived forecast pairs, and Copernicus 3D terrain. Raw station and climate series, pairs, and unpublished geometry are excluded from site/dt69. Clear private data or reload to end a local session. This static site has no Python inference service or uploads to a server.
