# Airlytics ✈️
### Free, local-first real-time flight telemetry and analytics

[![Python](https://img.shields.io/badge/Python-3.11%2B-blue.svg)](https://www.python.org/)
[![Apache Kafka](https://img.shields.io/badge/Apache%20Kafka-KRaft-black.svg)](https://kafka.apache.org/)
[![PySpark](https://img.shields.io/badge/PySpark-Structured%20Streaming-E25A1C.svg)](https://spark.apache.org/)
[![dbt Core](https://img.shields.io/badge/dbt-Core-FF694B.svg)](https://www.getdbt.com/)
[![DuckDB](https://img.shields.io/badge/DuckDB-local%20warehouse-FFF000.svg)](https://duckdb.org/)
[![Docker](https://img.shields.io/badge/Docker-local%20services-2496ED.svg)](https://www.docker.com/)

Airlytics turns public ADS-B flight-position data from the [OpenSky Network](https://opensky-network.org/) into useful flight and airspace analytics. It is designed to run on a developer's computer using free, open-source software. **The project does not require a Google Cloud account, a paid API, a managed Kafka service, or a cloud deployment.**

> **Cost rule: $0 project infrastructure.** Do not run Terraform against a cloud account, deploy cloud resources, or enable paid services for this project. OpenSky access is subject to its own fair-use limits and availability. GitHub-hosted Actions may have plan-specific usage limits; local checks are the default.

---

## Architecture

```mermaid
flowchart LR
  API["OpenSky Network API"] --> ING["Python poller / producer"]
  ING --> K["Apache Kafka (KRaft, Docker)"]
  K --> SP["PySpark Structured Streaming"]
  SP -->|bronze pings| P["data/bronze/flight-pings"]
  SP -->|watermark-closed sessions| S["data/silver/aircraft-sessions"]
  P --> DBT["dbt Core + dbt-duckdb"]
  S --> DBT
  DBT --> D["DuckDB analytical marts"]
  D --> API["FastAPI service (api/)"]
  API --> WEB["React + MapLibre + ECharts portal (frontend/)"]
  D --> UI["Legacy Streamlit dashboard (dashboard/)"]
```

| Layer | Technology | Responsibility |
|---|---|---|
| Source | OpenSky REST API | Public flight state vectors |
| Ingestion | Python | Polling, normalization, validation, event publishing |
| Message broker | Apache Kafka (KRaft) | Durable local event buffer and replay |
| Stream processing | PySpark Structured Streaming | Event-time handling, watermarks, deduplication and 15-minute sessions |
| Data lake | Parquet on local disk | Low-cost, columnar raw/processed storage |
| Warehouse | DuckDB | Local analytical database |
| Transformations | dbt Core + dbt-duckdb | Staging, marts and data quality tests |
| API | FastAPI + Pydantic | Typed REST API with OpenSky TTL cache, DuckDB reads & health probes |
| Web Portal | React + TypeScript + MapLibre GL JS + ECharts | Primary Editorial Intelligence UI (`frontend/`) |
| Legacy UI | Streamlit | Parallel prototype dashboard (`dashboard/`) |
| Runtime | Docker Compose + local Python + Node | Reproducible local development |

No BigQuery, Cloud Storage, Dataproc, Dataflow, Pub/Sub, Cloud Run, Artifact Registry, or paid managed services are required.

## Aircraft snapshot comparison

The Python ingestion service maintains a local SQLite state store at
`data/state/aircraft_state.sqlite` and compares ICAO24 identifiers across
successful OpenSky snapshots. The first successful snapshot establishes a
baseline. Later snapshots can emit `newly_observed`, `reappeared`, and
`no_longer_observed` events.

An aircraft is marked `no_longer_observed` only after it is absent from
`SNAPSHOT_MISSING_THRESHOLD` consecutive successful snapshots (default: 3).
HTTP failures and malformed API payloads do not advance this counter. Raw
ICAO24 values are compared even when a state vector has missing coordinates;
the existing position-ping validation and dead-letter behavior remain intact.

Observation-state events are published separately to
`KAFKA_SNAPSHOT_EVENTS_TOPIC` (default: `aircraft-observation-events`).
They describe changes in what OpenSky observed, not confirmed physical
geofence entry/exit or airport arrival/departure events.

Relevant settings:

- `SNAPSHOT_STATE_DB`: SQLite state database path.
- `SNAPSHOT_MISSING_THRESHOLD`: consecutive successful snapshots required
  before marking an aircraft no longer observed.
- `KAFKA_SNAPSHOT_EVENTS_TOPIC`: dedicated Kafka topic for comparison events.

The SQLite state file is local runtime data and should be backed up if the
comparison history must survive machine replacement. Do not commit it.

## Quickstart

### Prerequisites
- Docker Desktop (or Docker Engine) and Docker Compose
- Python 3.11+
- Java 17+ (required by PySpark)
- Git

### 1. Clone and configure

```bash
git clone https://github.com/mivishvajeet/Airlytics.git
cd Airlytics
cp .env.example .env
```

### 2. Start the local broker

```bash
docker compose up -d kafka kafka-ui
```

Kafka UI: http://localhost:8080

### 3. Install Python dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r ingest/requirements.txt
pip install -r spark/requirements.txt
pip install -r dashboard/requirements.txt
pip install dbt-core dbt-duckdb
```

### 4. Start the OpenSky producer

In a second terminal (with the virtual environment activated):

```bash
export STREAMING_SINK=kafka
export KAFKA_BOOTSTRAP_SERVERS=localhost:19092
export KAFKA_TOPIC=raw-flight-pings
python -m ingest.main
```

Respect OpenSky request limits. Keep the configured polling interval conservative; do not poll more frequently to try to obtain more data.

### 5. Start Spark

In a third terminal:

```bash
PYTHONPATH=. spark-submit \
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0 \
  spark/streaming_pipeline.py \
  --kafka-bootstrap localhost:19092 \
  --topic raw-flight-pings \
  --raw-output-path data/bronze/flight-pings \
  --raw-checkpoint-dir data/checkpoints/flight-pings \
  --output-path data/silver/aircraft-sessions \
  --checkpoint-dir data/checkpoints/aircraft-sessions
```

### 6. Transform and explore

After Spark has written Parquet files, configure and build the local dbt marts:

```bash
mkdir -p warehouse ~/.dbt
cp dbt_airlytics/profiles.yml.example ~/.dbt/profiles.yml
export RAW_PARQUET_PATH=data/bronze/flight-pings
export SESSION_PARQUET_PATH=data/silver/aircraft-sessions
export DUCKDB_PATH=warehouse/airlytics.duckdb
dbt debug --project-dir dbt_airlytics
dbt build --project-dir dbt_airlytics
```

The dbt staging model reads bronze pings, while the flight-session mart reads Spark's watermark-closed silver sessions. dbt does not attempt to rebuild streaming sessions from a finite snapshot. The activity mart reports sessions by date and callsign; it deliberately does not claim airport-to-airport routes.

Run the **React + FastAPI portal** (primary UI — see [docs/web-portal.md](docs/web-portal.md)):

```bash
uvicorn api.main:app --host 127.0.0.1 --port 8001
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/`.

Or run the legacy Streamlit dashboard:

```bash
streamlit run dashboard/app.py
```

The dashboard continues to show the current OpenSky snapshot on the map and reads completed sessions / daily activity from the local DuckDB marts. Run `dbt build` after Spark has produced Parquet files to refresh those curated tables. Airport takeoff / landing events remain withheld until a trajectory-based classifier is validated.

## Local commands

```bash
make up       # Start local Kafka and Kafka UI
make down     # Stop local containers
make logs     # Follow local service logs
make clean    # Stop services and remove local Kafka volume
```

`make clean` deletes the local Kafka data volume. It does not delete the Parquet data or DuckDB database.

## Repository map

```
Airlytics/
├── ingest/                 # OpenSky poller and Kafka producer
├── spark/                  # PySpark Structured Streaming
├── dbt_airlytics/          # dbt Core project (DuckDB target + airports seed)
├── api/                    # FastAPI backend serving live OpenSky & DuckDB marts
├── frontend/               # React + TypeScript + MapLibre GL JS + ECharts portal
├── dashboard/              # Parallel Streamlit dashboard prototype
├── data/                   # Local Parquet outputs and checkpoints (gitignored)
├── warehouse/              # Local DuckDB database (gitignored)
├── docker-compose.yml      # Local Kafka + Kafka UI
├── Makefile                # Local lifecycle commands
├── .env.example            # Safe local configuration defaults
├── infra/                  # Legacy GCP Terraform reference; do not apply
├── dataflow/               # Legacy Beam implementation; not in active path
└── dataform/               # Legacy Dataform implementation; not in active path
```

## Cost and safety guarantees

- All core compute and storage run locally.
- Kafka, Spark, DuckDB, dbt Core and Streamlit are used as local open-source tools.
- No cloud credentials are needed for the active local path.
- The GCP Terraform and Dataflow/Dataform directories are retained as historical learning material only. **Do not run `terraform apply` or the old cloud deployment workflow.**
- GitHub Actions is manual-only in this branch; running workflows on GitHub may consume the repository's included Actions allowance.
- OpenSky is an external data source, not an unlimited SLA-backed feed. Use conservative polling and comply with its current terms.

## Project status

The active local path is implemented: Kafka → PySpark Structured Streaming → bronze / silver Parquet → dbt Core + DuckDB → Streamlit curated sessions and daily aircraft activity. GitHub Actions exercises this path with deterministic Kafka fixture messages, including watermark closure of a session and a dashboard read-back check.

The automated integration uses controlled fixture data; a manual run against the live OpenSky API is still needed to validate source availability, request pacing, and sustained operation on a developer machine. Airport takeoff / landing inference and airport-to-airport route reconstruction are intentionally not claimed. Legacy GCP Terraform, Dataflow, and Dataform assets remain historical references and are not part of the active runtime.

See [the local runbook](docs/local-development.md) and [architecture decisions](DECISIONS.md).
