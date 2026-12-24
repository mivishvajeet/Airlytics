<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light.svg">
  <img alt="Airlytics — Real-Time Flight Telemetry and Airspace Analytics" src="docs/assets/hero-light.svg" width="100%">
</picture>

# Airlytics

Free, local-first streaming data platform that turns public [OpenSky Network](https://opensky-network.org/) ADS-B observations into deduplicated Parquet archives, watermark-closed aircraft sessions, tested DuckDB/dbt marts, and a real-time MapLibre GL JS portal — with **$0 managed cloud infrastructure**.

[![CI](https://github.com/mivishvajeet/Airlytics/actions/workflows/ci.yml/badge.svg)](https://github.com/mivishvajeet/Airlytics/actions/workflows/ci.yml)
![Stack](https://img.shields.io/badge/Kafka%203.9%20%C2%B7%20PySpark%203.5%20%C2%B7%20DuckDB%20%C2%B7%20dbt-18477F?style=flat-square)
![Frontend](https://img.shields.io/badge/FastAPI%20%C2%B7%20React%2019%20%C2%B7%20MapLibre%20%C2%B7%20ECharts-0B7285?style=flat-square)
![Cost](https://img.shields.io/badge/%240%20Local--First-157347?style=flat-square)

[Architecture](#architecture) · [Evidence](#verified-run-evidence) · [Quickstart](#quickstart) · [API](#api-reference) · [Case Study](#case-study) · [Limits](#cost-and-evidence-boundaries)

---

## Interface

Airlytics ships with an **Editorial Aviation Monograph** design system — warm paper light mode and a dedicated slate-charcoal dark mode. GitHub automatically renders the variant matching your theme:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/overview-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/overview-light.png">
  <img alt="Airlytics Airspace Operations overview" src="docs/assets/overview-light.png" width="100%">
</picture>

<details>
<summary>Watch the walkthrough GIF (all 11 portal views, light and dark)</summary>

<br>

<img src="docs/assets/airlytics-tour.gif" alt="Airlytics portal walkthrough across Overview, Live Airspace, Aircraft Explorer, Airport Intelligence, Traffic Analytics, Historical Replay, Pipeline Monitor, and Case Study" width="100%">

<sub>Live aircraft frames (`overview-*`, `airspace-light.png`, `aircraft-light.png`, `analytics-light.png`) are authentic captures from the `2026-12-24 06:08–06:16 UTC` OpenSky run prior to anonymous HTTP 429 quota exhaustion. Remaining views show real local DuckDB, Parquet, Kafka, and Spark state.</sub>

</details>

---

## Architecture

```mermaid
flowchart LR
  OS["OpenSky REST API"] --> ING["Python poller + SQLite outbox"]
  ING -->|raw-flight-pings| K["Apache Kafka 3.9 (KRaft)"]
  ING -->|aircraft-observation-events| K
  ING -->|deadletter-pings| K
  K --> SP["PySpark 3.5 Structured Streaming"]
  SP -->|deduplicated pings| BR["Bronze Parquet\ndata/bronze/flight-pings"]
  SP -->|15m gap + 10m watermark| SI["Silver Parquet\ndata/silver/aircraft-sessions"]
  BR --> DBT["dbt Core + dbt-duckdb"]
  SI --> DBT
  CSV["reference/airports.csv"] --> DBT
  DBT --> DB["DuckDB warehouse\nwarehouse/airlytics.duckdb"]
  OS -. TTL cache + 429 cooldown .-> API["FastAPI (api/)"]
  DB --> API
  BR --> API
  API --> WEB["React 19 + MapLibre + ECharts\nPortal & Case Study (frontend/)"]
  DB --> ST["Legacy Streamlit UI\n(dashboard/)"]
```

| Layer | Technology | Role |
|---|---|---|
| Ingestion | Python, SQLite (`ingest/`) | Normalization, validation, 3-miss visibility tracking, confirmed Kafka ACKs |
| Broker | Apache Kafka `3.9.0` KRaft (`docker-compose.yml`) | 3-partition topic buffer keyed by lowercase `icao24` + Kafka UI (`:8080`) |
| Stream processing | PySpark `3.5` (`spark/`) | Event-time deduplication, 10-min watermark, 15-min inactivity sessions, `10s` heartbeat |
| Storage | Snappy Parquet (`data/bronze`, `data/silver`) | Immutable accepted pings and watermark-closed session windows |
| Warehouse | DuckDB + dbt Core (`dbt_airlytics/`) | Staging views, `airports` seed (`15` hubs), marts, and `14` data quality tests |
| API | FastAPI + Pydantic (`api/`) | Typed REST API, `0.1°` bbox TTL cache, fail-fast HTTP 429 cooldown, Kafka lag probe |
| Web Portal | React 19, TypeScript, Vite, MapLibre, ECharts (`frontend/`) | 11 routes including Live Airspace, Replay, Pipeline Monitor, and Case Study |

---

## Verified Run Evidence

Measured from the local run on **2026-12-24 (`05:47–06:19 UTC`)** and GitHub Actions run [`51629225556`](https://github.com/mivishvajeet/Airlytics/actions/runs/51629225556) (`9a3a99e`):

| Metric | Observed Value | Notes |
|---|---|---|
| Live OpenSky cycles completed | `99` cycles | Stopped on anonymous HTTP 429 quota at `06:19:44 UTC` |
| Raw pings published to Kafka | `75,693` | Confirmed via `future.get()` before clearing SQLite outbox |
| Deduplicated Bronze Parquet rows | `65,783` (`765` files) | `13.1%` dedup ratio across `1,134` distinct `icao24` aircraft |
| Watermark-closed Silver sessions | `34` (`225` files) | 15-minute inactivity gap + 10-minute event-time watermark |
| DuckDB `main_marts` | `fact_flight_leg`: `34` · `fact_route_agg`: `34` · `dim_airport`: `15` | `assert_airspace_freshness` alerts honestly once OpenSky pauses |
| `fact_airport_event` | `0` rows | Withheld until a trajectory-based classifier is validated |
| API latency under HTTP 429 | `1,288 ms` (`analytics`: `52 ms`) | Fixed final-attempt sleep in `ingest/poller.py` + `45s` cooldown |
| GitHub Actions CI (`main`) | `success` | `local-pipeline` (Kafka → Spark → dbt) + `api-and-frontend` (tests, build, E2E) |

---

## Quickstart

Requires Docker, Python `3.11+`, Node `20+`, and Java `17` or `21`.

```bash
git clone https://github.com/mivishvajeet/Airlytics.git
cd Airlytics
cp .env.example .env
make up          # Start Kafka (localhost:19092) and Kafka UI (localhost:8080)
```

<details>
<summary>Full terminal-by-terminal local runbook</summary>

<br>

**1. Install Python dependencies**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r ingest/requirements.txt -r spark/requirements.txt \
            -r dashboard/requirements.txt -r api/requirements.txt
pip install dbt-core dbt-duckdb pytest
```

**2. Run ingestion producer** (Terminal 2)

```bash
STREAMING_SINK=kafka \
POLL_INTERVAL_SECONDS=30 \
KAFKA_BOOTSTRAP_SERVERS=localhost:19092 \
PYTHONPATH=. python -m ingest.main
```

`.env.example` defaults to `POLL_INTERVAL_SECONDS=10`; use `30` or higher to stay within OpenSky anonymous fair-use limits. Optional `OPENSKY_USERNAME` / `OPENSKY_PASSWORD` remain backend-only.

**3. Run PySpark Structured Streaming** (Terminal 3)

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

**4. Build DuckDB marts with dbt**

```bash
mkdir -p warehouse ~/.dbt
cp dbt_airlytics/profiles.yml.example ~/.dbt/profiles.yml
RAW_PARQUET_PATH=data/bronze/flight-pings \
SESSION_PARQUET_PATH=data/silver/aircraft-sessions \
DUCKDB_PATH=warehouse/airlytics.duckdb \
make dbt
python scripts/export_case_study_data.py
```

**5. Launch the API and React portal** (Terminals 4 & 5)

```bash
make api         # FastAPI at http://127.0.0.1:8001 (docs: /api/docs)
npm --prefix frontend install
make frontend    # React portal at http://127.0.0.1:5173
```

Legacy Streamlit prototype remains available via `make dashboard`. Run `make down` to stop Kafka containers (`make clean` also removes the local Kafka volume).

</details>

---

## API Reference

<details>
<summary>FastAPI endpoints (<code>http://127.0.0.1:8001/api/docs</code>)</summary>

<br>

| Method & Path | Purpose | Backing Source |
|---|---|---|
| `GET /api/v1/overview` | 4 KPIs (airborne-only avg speed), distributions, DuckDB series, health | OpenSky TTL cache + DuckDB |
| `GET /api/v1/aircraft` | Searchable, filterable, paginated aircraft list + `available_countries` | OpenSky TTL cache |
| `GET /api/v1/aircraft/{icao24}` | Single aircraft telemetry snapshot | OpenSky TTL cache |
| `GET /api/v1/aircraft/{icao24}/history` | Historical track for one aircraft | Bronze Parquet / DuckDB |
| `GET /api/v1/airspace/density` | Aggregated density grid (default `cell_size=0.75°`) | OpenSky TTL cache |
| `GET /api/v1/analytics/traffic` | Speed vs altitude, buckets, countries, daily/hourly/duration series | OpenSky + DuckDB |
| `GET /api/v1/analytics/replay` | Persisted Bronze Parquet observation window for scrubbing | `data/bronze/flight-pings` |
| `GET /api/v1/airports` | `15` verified global airport reference hubs | `reference/airports.csv` |
| `GET /api/v1/system/health` | Aggregate health + OpenSky and DuckDB status | Live probes |
| `GET /api/v1/system/pipeline` | 7-stage telemetry: Kafka end offsets, lag, Spark heartbeat, Parquet | Live probes |

</details>

<details>
<summary>Verification commands & repository layout</summary>

<br>

```bash
make test-all    # ingest, api, repo tests + frontend tests, typecheck & build
```

Production-build Playwright E2E smoke test (checks all 11 desktop & 11 mobile routes):

```bash
npm --prefix frontend run preview -- --host 127.0.0.1 --port 4173
EXPECT_LIVE_AIRSPACE=0 EXPECT_LIVE_PIPELINE=0 PORTAL_URL=http://127.0.0.1:4173 \
  node frontend/tests/e2e-smoke.mjs
```

```text
Airlytics/
├── ingest/             OpenSky poller, SQLite comparator/outbox, Kafka producer
├── spark/              PySpark 3.5 Structured Streaming + atomic heartbeat writer
├── dbt_airlytics/      dbt Core project (DuckDB target, airports seed, tests)
├── api/                FastAPI backend (TTL cache, 429 cooldown, Kafka lag probe)
├── frontend/           React 19 + TypeScript + MapLibre + ECharts portal + Case Study
├── case-study/         Standalone HTML monograph + technical-deep-dive.md
├── docs/assets/        Hero SVGs, screenshots, and walkthrough GIF
├── reference/          Verified 15-airport reference CSV
├── scripts/            export_case_study_data.py + CI Kafka fixture publisher
├── dashboard/          Legacy Streamlit prototype (retained alongside React)
└── infra/, dataflow/, dataform/, sql/   Historical GCP reference (do not apply)
```

</details>

---

## Case Study

Two editions share the exact same Editorial Aviation Monograph design system, real `CES255` (`781eb8`) end-to-end record trace, interactive two-clock sessionization visualizer, and incident post-mortems:

- **In-portal route:** `http://127.0.0.1:5173/case-study` (live-synced with FastAPI health and DuckDB charts)
- **Standalone HTML source:** [case-study/index.html](case-study/index.html) (serve locally with `python -m http.server` inside `case-study/` after running `python scripts/export_case_study_data.py`)
- **Long-form markdown notes:** [case-study/technical-deep-dive.md](case-study/technical-deep-dive.md)

---

## Cost and Evidence Boundaries

- **Cost rule:** **$0 managed cloud infrastructure.** Do not run `terraform apply` or legacy GCP workflows in `infra/`, `dataflow/`, `dataform/`, or `sql/`.
- **Honest data boundaries:** No takeoff, landing, or congestion events are inferred (`fact_airport_event` stays `0` rows). `fact_route_agg` keeps its legacy name for compatibility, but aggregates daily callsign/country activity — not origin–destination routes. No high-availability, exactly-once, or production SLA claims are made.
- **Additional docs:** [Local Development](docs/local-development.md) · [Web Portal Guide](docs/web-portal.md) · [Architecture Decisions](DECISIONS.md)
