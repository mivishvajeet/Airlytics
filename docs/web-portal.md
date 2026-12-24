# Airlytics Web Portal & FastAPI Backend

The redesigned **Airlytics Aviation Intelligence** portal pairs a React + TypeScript + Vite + Tailwind v4 frontend (`frontend/`) with a modular FastAPI backend (`api/`) that reuses the existing local-first OpenSky poller, airport reference data, and DuckDB/dbt marts.

The legacy Streamlit dashboard (`dashboard/`) remains available in parallel until you decide to retire it. The `case-study/` folder is completely separate and untouched.

## Quickstart

### 1. Start the FastAPI backend

```bash
source .venv/bin/activate
pip install -r api/requirements.txt
uvicorn api.main:app --host 127.0.0.1 --port 8001
```

Interactive OpenAPI docs: `http://127.0.0.1:8001/api/docs`

### 2. Start the React frontend

```bash
npm --prefix frontend install
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/`. Vite proxies `/api` requests to `http://127.0.0.1:8001`.

### 3. Optional: populate DuckDB history & replay data

The live OpenSky snapshot views work immediately with zero Docker services. To populate **Closed Aircraft Sessions**, **Activity Over Time**, **Hourly / Duration charts**, **Aircraft Track History**, and **Historical Replay**:

```bash
make up
STREAMING_SINK=kafka python -m ingest.main
PYTHONPATH=. spark-submit \
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0 \
  spark/streaming_pipeline.py
make dbt
```

## API Endpoints (`api/v1`)

| Method & Path | Backing Source | Notes |
|---|---|---|
| `GET /api/v1/overview?refresh=` | OpenSky snapshot + DuckDB | Airborne-only `avg_airborne_speed_kts`, altitude bins, top countries, honest pipeline status |
| `GET /api/v1/aircraft?bbox=&q=&status=&country=&min_alt=&max_alt=&sort=&order=&page=&page_size=` | OpenSky snapshot | Validated bbox queries, filtering, sorting, pagination |
| `GET /api/v1/aircraft/{icao24}` | OpenSky snapshot | Single aircraft lookup (hex validation + 404 when absent) |
| `GET /api/v1/aircraft/{icao24}/history?limit=` | Bronze Parquet (DuckDB) | Empty honest list until Parquet exists |
| `GET /api/v1/airspace/density?bbox=&cell_size=` | OpenSky snapshot | Grid-cell counts for airborne & ground aircraft |
| `GET /api/v1/analytics/traffic?start=&end=` | OpenSky + DuckDB | Speed vs altitude, completeness, position sources, session distributions |
| `GET /api/v1/analytics/replay?limit=` | Bronze Parquet (DuckDB) | `available: false` when no Parquet archive exists |
| `GET /api/v1/airports?q=&continent=` | `reference/airports.csv` | 15 verified global airports (7 marked `is_dbt_hub`) |
| `GET /api/v1/system/health` | Process cache + local files | `kafka` and `spark` honestly report `unmonitored` |
| `GET /api/v1/system/pipeline` | Process cache + local files | Per-stage artifact/poll telemetry |

## Environment Variables (Backend Only)

- `OPENSKY_URL` — defaults to `https://opensky-network.org/api/states/all`
- `OPENSKY_USERNAME`, `OPENSKY_PASSWORD` — optional OpenSky auth (never sent to browser)
- `BBOX_LAMIN`, `BBOX_LOMIN`, `BBOX_LAMAX`, `BBOX_LOMAX` — monitored region bounds (defaults to Western Europe: `47.5, -2.0, 54.5, 12.0`)
- `API_CACHE_TTL_SECONDS` — snapshot cache TTL (minimum `5`)
- `DUCKDB_PATH`, `DBT_MART_SCHEMA` — anchored to repository root when relative
- `RAW_PARQUET_PATH`, `SESSION_PARQUET_PATH`, `SNAPSHOT_STATE_DB` — local runtime paths
- `AIRLYTICS_CORS_ORIGINS` — comma-separated allowed origins (defaults to localhost `:5173`)

## Verification Commands

```bash
# Backend tests
PYTHONPATH=. .venv/bin/python -m unittest -v api/tests/test_api.py
PYTHONPATH=. .venv/bin/python -m unittest -v tests/test_dashboard_provider.py

# Frontend unit tests, typecheck & production build
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

## Security & Data Integrity Guardrails

- No credentials, tokens, or env vars are embedded in the frontend bundle.
- CSV exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, tab, CR).
- API responses never expose Python stack traces and set `X-Content-Type-Options: nosniff`.
- Null telemetry values render as `—` rather than `0`.
- No synthetic fallback data is ever substituted when OpenSky or DuckDB is unavailable.
- No unvalidated airport takeoff/landing/congestion events or fictional routes are generated.
- Kafka and PySpark are labelled `Unmonitored` until dedicated health-check exporters exist.
