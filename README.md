<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light.svg">
  <img alt="Airlytics — Real-Time Flight Telemetry & Airspace Analytics" src="docs/assets/hero-light.svg" width="100%">
</picture>

<br/>

[![CI](https://github.com/mivishvajeet/Airlytics/actions/workflows/ci.yml/badge.svg)](https://github.com/mivishvajeet/Airlytics/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.11%2B-18477F?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![Apache Kafka](https://img.shields.io/badge/Kafka-3.9%20KRaft-11171F?style=flat-square&logo=apachekafka&logoColor=white)](https://kafka.apache.org/)
[![PySpark](https://img.shields.io/badge/PySpark-3.5%20Streaming-C2410C?style=flat-square&logo=apachespark&logoColor=white)](https://spark.apache.org/)
[![DuckDB](https://img.shields.io/badge/DuckDB-OLAP-18477F?style=flat-square&logo=duckdb&logoColor=white)](https://duckdb.org/)
[![dbt Core](https://img.shields.io/badge/dbt-Core-D9532F?style=flat-square&logo=dbt&logoColor=white)](https://www.getdbt.com/)
[![FastAPI](https://img.shields.io/badge/FastAPI-REST-0B7285?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React%2019-TypeScript%20+%20Vite-18477F?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![MapLibre](https://img.shields.io/badge/MapLibre-GL%20JS-0B7285?style=flat-square)](https://maplibre.org/)
[![Cost](https://img.shields.io/badge/Infrastructure-%240%20Local--First-157347?style=flat-square)](#-cost--evidence-boundaries)

**A $0 local-first streaming data platform turning public OpenSky ADS-B vectors into deduplicated Parquet archives, watermark-closed sessions, tested DuckDB/dbt marts, a WebGL airspace portal, and an interactive engineering case study.**

[Interactive Tour](#-interactive-portal-tour) · [Architecture](#-architecture) · [Portal Gallery](#-portal-gallery) · [Live Evidence](#-verified-run-evidence) · [Quickstart](#-quickstart-0-local-first) · [API Reference](#-api-reference) · [Case Study](case-study/index.html)

</div>

---

## 🎬 Interactive Portal Tour

> Automated walkthrough recorded from the live local portal: **Overview (Light & Dark)** → **Live Airspace Explorer (456 live aircraft)** → **Aircraft Explorer** → **Airport Intelligence** → **Traffic Analytics** → **Historical Replay (65,783 Bronze rows)** → **Pipeline Monitor** → **Engineering Case Study (Light & Dark)**.

<p align="center">
  <img src="docs/assets/airlytics-tour.gif" alt="Airlytics interactive walkthrough across all portal pages, light and dark themes, and engineering case study" width="100%">
</p>

> [!NOTE]
> Live snapshot captures (`overview-*`, `airspace-light.png`, `aircraft-light.png`, `analytics-light.png`) are authentic frames from the `2026-12-24 06:08–06:16 UTC` live OpenSky session before anonymous HTTP 429 quota limits kicked in. `case-study-*`, `airports-light.png`, `pipeline-light.png`, and `replay-light.png` were captured from the redesigned v1.0 portal backed by real local DuckDB, Parquet, Kafka, and Spark state. No synthetic flight positions are ever substituted.

---

## 🌗 Light & Dark Editorial Design System

GitHub automatically displays the matching Airlytics theme below based on your viewer preference (`prefers-color-scheme`):

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/overview-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/overview-light.png">
    <img alt="Airlytics Airspace Operations Overview" src="docs/assets/overview-light.png" width="100%">
  </picture>
</p>

- **Light system:** Warm archival paper canvas (`#F5F4EF`), white surfaces, deep ink (`#11171F`), aviation blue (`#18477F`), telemetry cyan (`#0B7285`), sharp `2–6px` radii, hairline rules.
- **Dark system:** Dedicated slate-charcoal monograph (`#0B0F14` / `#121820`), Carto Dark Matter basemap, luminous cyan aircraft vectors (`#42B5CB`).
- **Typography:** `Manrope` display headings, `Inter` body text, `IBM Plex Mono` tabular numerals everywhere.

---

## 🏗 Architecture

```mermaid
flowchart LR
  OS["OpenSky REST API"] --> ING["Python Poller & SQLite Outbox"]
  ING -->|raw-flight-pings| K["Apache Kafka 3.9 (KRaft)"]
  ING -->|aircraft-observation-events| K
  ING -->|deadletter-pings| K
  K --> SP["PySpark 3.5 Structured Streaming"]
  SP -->|deduplicated pings| BR["Bronze Parquet\ndata/bronze/flight-pings"]
  SP -->|15m gap + 10m watermark| SI["Silver Parquet\ndata/silver/aircraft-sessions"]
  BR --> DBT["dbt Core + dbt-duckdb"]
  SI --> DBT
  CSV["reference/airports.csv\n(15 hubs)"] --> DBT
  DBT --> DB["DuckDB Warehouse\nwarehouse/airlytics.duckdb"]
  OS -. TTL cache + fail-fast 429 .-> API["FastAPI Backend (api/)"]
  DB --> API
  BR --> API
  API --> WEB["React 19 + MapLibre + ECharts\nWeb Portal & Case Study (frontend/)"]
  DB --> ST["Legacy Streamlit UI\n(dashboard/)"]
```

| Layer | Component | Responsibility |
|---|---|---|
| **Source** | OpenSky Network REST API | Public ADS-B state vectors over HTTPS with conservative polling |
| **Ingestion** | Python + SQLite outbox (`ingest/`) | Normalization, validation, 3-miss visibility diffing, confirmed Kafka ACKs |
| **Broker** | Apache Kafka 3.9 KRaft (`docker-compose.yml`) | 3-partition local event buffer keyed by lowercase `icao24` + Kafka UI (`:8080`) |
| **Streaming** | PySpark 3.5 (`spark/`) | Event-time deduplication, 10-min watermark, 15-min inactivity session windows, `10s` heartbeat |
| **Lake** | Snappy Parquet (`data/bronze`, `data/silver`) | Immutable raw-valid pings + watermark-closed session outputs |
| **Warehouse** | DuckDB + dbt Core (`dbt_airlytics/`) | `stg_raw_pings`, `airports` seed, `fact_flight_leg`, `fact_route_agg`, `dim_airport`, 14 data tests |
| **API** | FastAPI + Pydantic (`api/`) | Typed REST API, `0.1°` bbox TTL cache, fail-fast HTTP 429 cooldown (`1.29s`), Kafka lag probes |
| **Portal** | React 19 + TS + Vite + MapLibre + ECharts (`frontend/`) | 11 routes including Live Airspace, Historical Replay, Pipeline Monitor & **Case Study** |
| **Monograph** | Standalone `case-study/index.html` | Self-contained HTML/SVG twin sharing v1.0 tokens, dark mode & DuckDB `activity.json` |

---

## 📸 Portal Gallery

| Live Airspace Explorer (`MapLibre GL JS`) | Traffic Analytics (`Apache ECharts`) |
| :---: | :---: |
| <img src="docs/assets/airspace-light.png" alt="Live Airspace Explorer showing 456 real aircraft plotted with headings" width="100%"> | <img src="docs/assets/analytics-light.png" alt="Traffic Analytics with speed-altitude scatter, density grid, and DuckDB charts" width="100%"> |
| **456 live aircraft** with heading icons, airport circles, bbox query, filters & drawer | Airborne-only speed vs altitude, `0.75°` density cells & live DuckDB session charts |

| Airport Intelligence (`15 Verified Hubs`) | Pipeline Monitor (`Live Probes`) |
| :---: | :---: |
| <img src="docs/assets/airports-light.png" alt="Airport Intelligence map and table" width="100%"> | <img src="docs/assets/pipeline-light.png" alt="Pipeline Monitor showing honest OpenSky offline state and healthy local stages" width="100%"> |
| Reference coordinates from CSV — zero inferred takeoffs or landings | Real Kafka end offsets, Spark heartbeat age, Parquet counts & honest `OFFLINE` status |

| Historical Replay (`65,783 Bronze Pings`) | Engineering Case Study (Integrated Monograph) |
| :---: | :---: |
| <img src="docs/assets/replay-light.png" alt="Historical Replay scrubbing 65,783 recorded Bronze rows" width="100%"> | <img src="docs/assets/case-study-light.png" alt="Integrated Engineering Case Study inside Airlytics portal" width="100%"> |
| Scrub real persisted Parquet observations (`05:47:41 → 06:19:23 UTC`) | Interactive 7-stage contract inspector, layer tabs & live DuckDB evidence |

| Case Study — Dark Monograph | Mobile Responsive (`390×844`) |
| :---: | :---: |
| <img src="docs/assets/case-study-dark.png" alt="Case Study dark theme" width="100%"> | <img src="docs/assets/overview-mobile.png" alt="Airlytics mobile responsive view" width="260"> |
| Dedicated slate-charcoal dark theme with full visual parity | Zero horizontal overflow verified by Playwright across **10/10 mobile routes** |

---

## 📊 Verified Run Evidence

Measured from the local end-to-end run on **`2026-12-24` (`05:47–06:19 UTC`)** and GitHub Actions CI run [`51526713285`](https://github.com/mivishvajeet/Airlytics/actions/runs/51526713285):

| Metric | Observed Value | Source / Verification |
|---|---|---|
| Live OpenSky cycles completed | **`99` cycles** | Producer hit anonymous HTTP 429 quota at `06:19:44 UTC` |
| Raw pings published to Kafka | **`75,693` pings** | `ingest/main.py` with confirmed Kafka send futures |
| Deduplicated Bronze Parquet rows | **`65,783` rows** (`765` files) | **`13.1%` dedup ratio** (`1,134` distinct `icao24` aircraft) |
| Watermark-closed Silver sessions | **`34` sessions** (`225` files) | 15-min inactivity gap + 10-min event-time watermark |
| DuckDB `main_marts` rows | `fact_flight_leg`: `34` · `fact_route_agg`: `34` · `dim_airport`: `15` | `dbt build` (`assert_airspace_freshness` rightly alerts after 429 stop) |
| Airport events (`fact_airport_event`) | **`0` rows** | Intentionally withheld until trajectory classifier is validated |
| API fail-fast during HTTP 429 | **`1,288 ms`** (`analytics`: `52 ms`) | Fixed wasted final retry sleep + 45s cooldown (was `>10s` timeout) |
| GitHub Actions CI (`main`) | **`success`** (`local-pipeline` + `api-and-frontend`) | Kafka → Spark → dbt + FastAPI tests + Vite build + Playwright E2E |

---

## 🚀 Quickstart ($0 Local-First)

<details>
<summary><b>Click to expand step-by-step local runbook (macOS / Linux)</b></summary>

### Prerequisites
- Docker Desktop (or Engine + Compose)
- Python `3.11+`
- Node.js `20+`
- Java `17` or `21` (required by PySpark)

### 1. Clone, configure, and start Kafka
```bash
git clone https://github.com/mivishvajeet/Airlytics.git
cd Airlytics
cp .env.example .env
make up
```
Kafka broker: `localhost:19092` · Kafka UI: http://localhost:8080

### 2. Install Python dependencies
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r ingest/requirements.txt -r spark/requirements.txt -r dashboard/requirements.txt -r api/requirements.txt
pip install dbt-core dbt-duckdb pytest
```

### 3. Start OpenSky ingestion producer (Terminal 2)
```bash
STREAMING_SINK=kafka \
POLL_INTERVAL_SECONDS=30 \
KAFKA_BOOTSTRAP_SERVERS=localhost:19092 \
PYTHONPATH=. python -m ingest.main
```
> Keep polling intervals conservative to respect OpenSky fair-use limits. Optionally configure `OPENSKY_USERNAME` / `OPENSKY_PASSWORD` in `.env` (backend only — never sent to the browser).

### 4. Start PySpark Structured Streaming (Terminal 3)
```bash
PYTHONPATH=. spark-submit \
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0 \
  spark/streaming_pipeline.py \
  --kafka-bootstrap localhost:19092 \
  --topic raw-flight-pings \
  --starting-offsets earliest \
  --raw-output-path data/bronze/flight-pings \
  --raw-checkpoint-dir data/checkpoints/flight-pings \
  --output-path data/silver/aircraft-sessions \
  --checkpoint-dir data/checkpoints/aircraft-sessions \
  --heartbeat-path data/state/spark_heartbeat.json
```

### 5. Build DuckDB marts with dbt
```bash
mkdir -p warehouse ~/.dbt
cp dbt_airlytics/profiles.yml.example ~/.dbt/profiles.yml
RAW_PARQUET_PATH=data/bronze/flight-pings \
SESSION_PARQUET_PATH=data/silver/aircraft-sessions \
DUCKDB_PATH=warehouse/airlytics.duckdb \
dbt build --project-dir dbt_airlytics
python scripts/export_case_study_data.py
```

### 6. Launch FastAPI & React Portal
```bash
# Terminal 4 — FastAPI backend (Swagger at http://127.0.0.1:8001/api/docs)
uvicorn api.main:app --host 127.0.0.1 --port 8001

# Terminal 5 — React portal (http://127.0.0.1:5173/)
npm --prefix frontend install
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173
```

Open **`http://127.0.0.1:5173/`** for the operations portal, or **`http://127.0.0.1:5173/case-study`** for the integrated Engineering Case Study.

*(Optional legacy Streamlit prototype: `streamlit run dashboard/app.py`)*

</details>

---

## 🔌 API Reference

<details>
<summary><b>Click to expand FastAPI endpoints (<code>http://127.0.0.1:8001/api/docs</code>)</b></summary>

| Method & Path | Purpose | Data Source |
|---|---|---|
| `GET /api/v1/overview` | 4 core KPIs (airborne-only avg speed), distributions, DuckDB series & health | OpenSky TTL cache + DuckDB |
| `GET /api/v1/aircraft` | Paginated, filterable, sortable aircraft registry + full `available_countries` | OpenSky TTL cache |
| `GET /api/v1/aircraft/{icao24}` | Single aircraft telemetry snapshot | OpenSky TTL cache |
| `GET /api/v1/aircraft/{icao24}/history` | Historical observation track for an aircraft | Bronze Parquet / DuckDB |
| `GET /api/v1/airspace/density` | Aggregated `0.75°` geographic traffic density cells | OpenSky TTL cache |
| `GET /api/v1/analytics/traffic` | Speed/altitude scatter, buckets, countries, daily/hourly/duration series | OpenSky + DuckDB |
| `GET /api/v1/airports` | 15 verified global airport reference hubs | `reference/airports.csv` |
| `GET /api/v1/replay` | Recorded Bronze Parquet observation window for scrubbing | `data/bronze/flight-pings` |
| `GET /api/v1/system/health` | Overall health + OpenSky/DuckDB status | Live probes |
| `GET /api/v1/system/pipeline` | 7-stage telemetry (Kafka end offsets, lag, Spark heartbeat, Parquet, SQLite) | Live probes |

</details>

---

## 📐 Data Contracts & Testing

<details>
<summary><b>Two-clock sessionization, snapshot diffing & verification commands</b></summary>

- **Snapshot Comparator (`ingest/`):** Tracks `icao24` presence in `data/state/aircraft_state.sqlite`. Marks aircraft `no_longer_observed` only after `SNAPSHOT_MISSING_THRESHOLD` (default `3`) consecutive successful snapshots. HTTP failures never advance the counter.
- **Confirmed Kafka Delivery:** `ingest/kafka_producer.py` awaits `future.get()` ACKs before clearing SQLite outbox rows.
- **Two Clocks in Spark:** `10-minute` event-time watermark bounds late-event state; `15-minute` inactivity gap closes an aircraft activity session.
- **Honest Nulls:** Missing `baro_altitude`, `callsign`, or `vertical_rate` render as `—`, never coerced to `0`.

```bash
# Unit tests
PYTHONPATH=. python -W error::ResourceWarning -m unittest discover -s api/tests -v
PYTHONPATH=. python -m unittest discover -s ingest/tests -v
PYTHONPATH=. python -m unittest discover -s tests -v
npm --prefix frontend test

# Typecheck, production build & worker verification
npm --prefix frontend run typecheck
npm --prefix frontend run build
test -f frontend/dist/assets/maplibre-gl-worker.mjs

# Production-build Playwright E2E smoke test
npm --prefix frontend run preview -- --host 127.0.0.1 --port 4173
EXPECT_LIVE_AIRSPACE=0 EXPECT_LIVE_PIPELINE=0 PORTAL_URL=http://127.0.0.1:4173 \
  node frontend/tests/e2e-smoke.mjs
```

</details>

<details>
<summary><b>Repository map & environment variables (zero secrets in browser)</b></summary>

```text
Airlytics/
├── ingest/             # OpenSky poller, SQLite snapshot comparator/outbox & Kafka producer
├── spark/              # PySpark 3.5 Structured Streaming + atomic heartbeat writer
├── dbt_airlytics/      # dbt Core project (DuckDB target, airports seed, UTC freshness tests)
├── api/                # FastAPI REST backend with TTL cache, fail-fast 429 & Kafka lag probe
├── frontend/           # React 19 + TS + Tailwind v4 + MapLibre GL JS + ECharts portal + Case Study
├── case-study/         # Standalone HTML/SVG monograph sharing v1.0 tokens + deep-dive notes
├── docs/assets/        # Light/dark hero SVGs, 2x Retina screenshots & animated walkthrough GIF
├── reference/          # Static verified airports CSV (15 hubs)
├── scripts/            # Case-study DuckDB export script & CI Kafka fixture publisher
├── dashboard/          # Legacy Streamlit prototype retained alongside React portal
└── infra/, dataflow/, dataform/, sql/  # Historical GCP reference assets (do NOT apply)
```

Backend-only env vars (`OPENSKY_USERNAME`, `OPENSKY_PASSWORD`, `DUCKDB_PATH`, `KAFKA_BOOTSTRAP_SERVERS`, `SPARK_HEARTBEAT_PATH`) stay strictly on the server and are never bundled into `frontend/dist/`.

</details>

---

## ⚖ Cost & Evidence Boundaries

- **Cost rule:** **$0 managed cloud infrastructure.** Do not run `terraform apply` or legacy GCP scripts (`infra/`, `dataflow/`, `dataform/`, `sql/`).
- **Intentionally withheld claims:** No confirmed takeoff/landing/congestion events (`fact_airport_event` = `0` rows), no origin–destination route reconstruction, no HA/exactly-once/SLA claims.
- **`fact_route_agg` naming:** Preserves its historical table name for compatibility; strictly reports daily callsign/country activity.
- **Further reading:** [Local Development Runbook](docs/local-development.md) · [Web Portal Guide](docs/web-portal.md) · [Technical Deep Dive](case-study/technical-deep-dive.md) · [Architecture Decisions](DECISIONS.md)
