# Airlytics — Portfolio & Technical Interview Guide

This guide reflects the **active `$0 local-first` Airlytics architecture** (see [DECISIONS.md](DECISIONS.md)). Legacy GCP Terraform, Apache Beam/Dataflow, and Dataform directories are retained as historical reference only and are **not** deployed or claimed as active runtime systems.

---

## 1. The 30-Second Elevator Pitch

> *"Airlytics is a local-first, real-time flight telemetry and airspace analytics platform built on free open-source tooling. It polls ADS-B state vectors from the OpenSky Network REST API, tracks observation visibility across snapshots with a persistent SQLite outbox, buffers valid events and dead-letter payloads in Apache Kafka (KRaft), and uses PySpark Structured Streaming with a 10-minute watermark and 15-minute inactivity session windows to emit Bronze pings and closed Silver sessions to Parquet. Downstream, dbt Core on DuckDB builds curated analytical marts served alongside live snapshots by a typed FastAPI backend and a React + TypeScript + MapLibre GL JS + Apache ECharts portal."*

---

## 2. Accurate Resume Bullet Points (No Invented Metrics)

- **Built a local-first streaming flight telemetry platform** using Python, Apache Kafka (KRaft), PySpark Structured Streaming, Parquet, DuckDB, dbt Core, FastAPI, and React/TypeScript — zero required cloud spend.
- **Engineered resilient OpenSky ADS-B ingestion** with coordinate/schema validation, dead-letter topic routing, retry/backoff on HTTP 429/5xx, a SQLite 3-miss snapshot visibility comparator with durable outbox, and explicit Kafka send-future acknowledgment to prevent false outbox commits.
- **Implemented event-time sessionization in PySpark Structured Streaming** using a 10-minute watermark, natural-key deduplication (`icao24`, `event_time`, `latitude`, `longitude`), and 15-minute inactivity windows writing Bronze pings and watermark-closed Silver sessions to Snappy Parquet with a streaming heartbeat file.
- **Unified reference data and curated modeling in dbt Core + DuckDB**, syncing `reference/airports.csv` through `dbt seed` (`stg_airports`) and intentionally withholding unvalidated takeoff/landing events and fictional airport-to-airport routes.
- **Designed and engineered a multi-view aviation intelligence portal** (React 19, TypeScript, Tailwind CSS, MapLibre GL JS, Apache ECharts) backed by a typed FastAPI service with TTL-cached viewport queries, CSV formula-injection neutralization, route-level code splitting, tree-shaken ECharts, and honest pipeline health probes.

> After running a timed local soak test against live OpenSky + Docker Kafka + PySpark + DuckDB, add only **measured** numbers (polls, valid/DLQ counts, latency, DuckDB query times, hardware specs). Never invent throughput, latency, or accuracy claims.

---

## 3. High-Value Technical Interview Questions

### Q1: Why separate Kafka, PySpark, DuckDB/dbt, and FastAPI instead of calling OpenSky straight from the browser?
- Exposes zero credentials to the browser, respects OpenSky fair-use limits through server-side TTL caching (`0.1°` bbox keys), decouples polling from stateful stream processing, preserves immutable Parquet history, and keeps live point-in-time snapshots strictly separate from watermark-closed historical sessions.

### Q2: Why use a SQLite outbox + explicit Kafka future acknowledgment?
- Marking an observation-visibility event (`newly_observed`, `reappeared`, `no_longer_observed`) as published before confirming the Kafka `Future` causes silent event loss if the broker rejects or drops a record. Persisting events in SQLite in the same transaction as aircraft state updates and awaiting `future.get(timeout=...)` ensures at-least-once retry across crashes and broker outages.

### Q3: What is the difference between the 10-minute watermark and the 15-minute session gap?
- The **15-minute session gap** groups observations for one aircraft (`icao24`) into a single activity session when pauses are shorter than 15 minutes. The **10-minute watermark** tells Spark how long to wait for late out-of-order event timestamps before closing and emitting a session in append mode.

### Q4: Why don't you claim airport takeoffs, landings, or origin-destination routes?
- Isolated OpenSky state vectors do not contain scheduled origin/destination airport IDs, and proximity to an airport coordinate alone does not prove a takeoff or landing (e.g., overflights or missing ground pings). `fact_airport_event` stays intentionally empty (`WHERE FALSE`), and `fact_route_agg` explicitly models daily aircraft/callsign activity.

### Q5: How do you handle observability honestly in the Pipeline Monitor?
- OpenSky reports actual HTTP status, latency, raw vs accepted vs DLQ counts. SQLite reports read-only tracked ICAO24 and pending outbox counts. Kafka uses a `0.4s` TCP socket reachability probe (explicitly noting consumer lag is unmonitored). PySpark emits an atomic heartbeat JSON every `10s` (`healthy` ≤ `60s`, `degraded` if stale). Missing Parquet/DuckDB artifacts report `Not built` rather than fake green indicators.

---

## 4. Legacy Reference Note

Earlier cloud-architecture learning files remain in `infra/`, `dataflow/`, `dataform/`, and `sql/`. GitHub Actions cloud deployment (`cd.yml`) is disabled and manual-only (`workflow_dispatch`).
