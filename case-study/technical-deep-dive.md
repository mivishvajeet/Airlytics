# Airlytics — Engineering Case Study

## From public flight observations to trustworthy analytical data

**Project type:** Independent data engineering project  
**Runtime:** Local-first; open-source components  
**Data source:** OpenSky Network REST API  
**Primary question:** How do we turn frequently arriving aircraft observations into data that can be validated, processed over time, queried and explained—without pretending that a position feed is a complete flight record?

---

## Executive summary

Airlytics is a local-first streaming data engineering project built around a deceptively simple input: aircraft state vectors returned by the OpenSky Network.

A state vector is an observation of an aircraft at a point in time. It can contain an aircraft identifier, callsign, position, altitude, speed, heading and other attributes. It is not, by itself, a complete journey, an airport arrival, a departure record or a commercial flight schedule. Some fields can be null, and the meaning of a timestamp depends on which part of the observation it describes.

The engineering challenge is therefore not drawing aircraft on a map. It is building a disciplined data path around imperfect, time-dependent observations:

1. Retrieve data from an external source without treating it as an unlimited feed.
2. Convert positional API fields into a consistent event schema.
3. Separate usable position observations from records that cannot safely enter the analytical stream.
4. Buffer events so ingestion and processing are independent.
5. handle duplicates, event time and inactivity gaps.
6. Persist both detailed observations and derived sessions in a portable format.
7. Build analytical models that answer questions the source data can genuinely support.

The active architecture uses Python, Apache Kafka in KRaft mode, PySpark Structured Streaming, Parquet, DuckDB, dbt Core and Streamlit. The core workflow is designed to run locally; cloud services are not required.

The repository includes a deterministic integration workflow that exercises the local pipeline with controlled fixture messages, checks for Bronze and closed Silver Parquet outputs, builds dbt marts, and verifies that the dashboard provider can read curated data. This is meaningful integration evidence, but it is not a production SLA, a sustained live-feed benchmark or proof of high availability. A manual run against the live OpenSky API remains necessary to validate source access, request pacing and sustained operation on a developer machine.

**The central result is an inspectable engineering workflow—not a claim to operate a production flight-tracking service.**

---

## 1. Context: why raw flight observations are not analytics

The OpenSky REST API exposes state vectors. Its documentation describes the response as a timestamp plus a two-dimensional array of aircraft state records. Each record uses positional indexes, and fields such as callsign, position, altitude and velocity may be null.

That creates several data-engineering problems before an analyst can ask even basic questions:

- A positional array is easy to misread or map to the wrong field.
- A missing coordinate is not necessarily an API outage; the source can legitimately have incomplete information.
- Position time and last-contact time are different concepts.
- A snapshot is not a complete historical track.
- Repeated polling can return the same aircraft again, so repeated observations need a clear identity.
- A period of silence from the feed is not proof that an aircraft landed or completed a route.

OpenSky also documents access limits and API-credit rules. Its live API is intended for research and non-commercial use; its public REST data should not be presented as a commercial flight schedule or a source of passenger, cancellation or delay information.

### The problem statement

**How can we turn a changing stream of public aircraft observations into a consistent, time-aware and testable analytical dataset while preserving the difference between what was observed and what we infer?**

This project explores the data platform patterns needed to answer that question.

### What success means here

Success is not a large aircraft count or an impressive animated map. It means:

- the source response is mapped correctly;
- invalid records are visible rather than silently hidden;
- event time is preserved separately from ingestion time;
- downstream processing can be restarted and tested;
- session logic has explicit, explainable rules;
- analytical tables do not claim facts absent from the source;
- the local pipeline can be reproduced without paid cloud infrastructure.

---

## 2. The architecture at a glance

```mermaid
flowchart LR
    A[OpenSky REST API] --> B[Python poller]
    B --> C[Parse and normalize]
    C -->|valid position pings| D[Kafka: raw-flight-pings]
    C -->|rejected records| E[Kafka: deadletter-pings]
    D --> F[PySpark Structured Streaming]
    F --> G[Event-time watermark]
    G --> H[Deduplicate observations]
    H --> I[Bronze Parquet]
    H --> J[15-minute inactivity sessions]
    J --> K[Silver Parquet]
    I --> L[DuckDB + dbt]
    K --> L
    L --> M[Curated activity marts]
    M --> N[Streamlit analytics]
```

The architecture separates collection, transport, processing, storage, modelling and presentation. Each layer has a narrow responsibility and a defined output.

| Layer | Technology | Responsibility | Why it exists |
|---|---|---|---|
| Source | OpenSky REST API | Supplies public state-vector observations | A real external telemetry source |
| Ingestion | Python | Polls, maps, validates and timestamps records | Keeps API handling separate from stream processing |
| Event transport | Apache Kafka (KRaft) | Holds published events in topics | Decouples the producer from consumers and supports replay |
| Stream processing | PySpark Structured Streaming | Parses, deduplicates and sessionizes observations | Handles event-time data and stateful grouping |
| Detailed storage | Parquet | Stores accepted pings and completed sessions | Portable, columnar files that both Spark and DuckDB can use |
| Analytical engine | DuckDB | Queries local Parquet and materializes analytical tables | Analytical SQL without a managed warehouse |
| Transformations | dbt Core + dbt-duckdb | Organizes SQL models and data tests | Makes business logic version-controlled and testable |
| Presentation | Streamlit | Shows live snapshots and curated analysis | Makes the outputs explorable |
| Local runtime | Docker Compose | Runs Kafka and Kafka UI locally | Reproducible setup without a managed broker |

### An important architecture boundary

The repository contains older Google Cloud / Apache Beam / Dataflow / BigQuery / Dataform assets. Those files are retained as historical learning material. They are not part of the active local runtime described in this report.

The current design is:

**Python → Kafka → PySpark → Parquet → DuckDB/dbt → Streamlit**

It is not a combined Kafka-and-Pub/Sub or Spark-and-Dataflow deployment.

---

## 3. Challenge one — collecting data without over-trusting the source

### The challenge

The source is external and outside the application's control. It can be slow, unavailable, rate-limited or return an empty state list. A successful HTTP response can still contain records with incomplete fields.

A robust ingestion process must distinguish at least four situations:

1. A successful response containing valid position observations.
2. A successful response containing no matching observations.
3. A response that contains records but some cannot be normalized.
4. A failed request that should be retried or surfaced.

Treating all four as the same outcome leads to misleading dashboards and unreliable downstream data.

### The solution in Airlytics

The ingestion path is split across the poller, normalization model and publisher:

- `ingest/poller.py` performs the HTTP request, applies configured retry/backoff behaviour and coordinates a poll cycle.
- `ingest/models.py` maps the positional OpenSky vector into a named `NormalizedFlightPing` structure.
- `ingest/kafka_producer.py` publishes accepted pings to Kafka and rejected records to a separate dead-letter topic.

The normalized event carries both:

- `event_timestamp`: the time associated with the aircraft observation;
- `ingest_timestamp`: when the application received and normalized it.

That distinction is fundamental. If the source observation happened at 10:00 but the application received it at 10:03, using ingestion time as event time would distort the sequence of observed activity.

### Data validation

The current parser checks the vector shape, aircraft identifier and coordinate availability. It converts coordinates to numeric values and enforces latitude and longitude bounds. Optional measures such as altitude, speed and vertical rate are converted safely and can remain null.

Records rejected by the parser carry a reason such as:

- `invalid_vector_shape`
- `missing_icao24`
- `missing_coordinates`
- `coordinates_out_of_bounds`
- `non_numeric_coordinates`

### A deliberate limitation to explain

The current canonical position-ping model requires coordinates. That is appropriate for the map and position-based analytical path, but it means an observation with a valid aircraft identifier and no coordinates is not retained as a valid position ping. The repository's snapshot-comparison path separately tracks aircraft identifiers across successful snapshots.

This is a design boundary, not proof that every source record is complete. A future schema could preserve a broader raw-observation layer before applying position-specific validation, allowing non-position observations to remain queryable without contaminating map outputs.

### Operational guardrail

OpenSky's access policies and quotas can change. The poller should use conservative intervals, avoid parallel requests that duplicate work, respect retry guidance and use fixtures for repeatable development. A successful empty response should not be converted into fabricated aircraft rows.

---

## 4. Challenge two — separating ingestion from processing

### The challenge

If the API poller performs all transformations and dashboard updates itself, collection becomes tightly coupled to every downstream operation. A slow consumer can interfere with ingestion, and replaying an earlier event set becomes difficult.

### The solution: Kafka as an event boundary

Airlytics publishes normalized pings to the `raw-flight-pings` topic and rejected records to `deadletter-pings`.

The producer keys each valid ping by `icao24`, the aircraft transponder identifier. Kafka uses message keys to determine partition placement; ordering is provided within a partition, not as a global order across every partition. Keying by aircraft is therefore a useful way to keep one aircraft's messages together for ordered consumption, while allowing different partitions to be processed in parallel.

The producer configures acknowledgements and retries, and flushes the producer after publishing a batch. These settings improve delivery behaviour, but they do not by themselves establish end-to-end exactly-once processing.

### Why a dead-letter topic matters

A rejected record should not disappear without explanation. A dead-letter path creates a place to inspect records that fail normalization or validation.

The next operational step is to make the DLQ measurable and actionable: track its count and rate, retain the failure reason and stage, and define a safe replay or correction procedure. A DLQ that nobody inspects is only a parking lot.

### Trade-off

A local single-broker Kafka deployment is useful for learning topics, keys, partitions, offsets and consumer behaviour. It is not a highly available Kafka cluster. The project deliberately accepts that limitation to keep the development environment understandable and free of managed-service charges.

---

## 5. Challenge three — turning observations into time-based sessions

### The challenge

An aircraft may produce many observations over time. Analysts often want a higher-level unit than an individual ping: a period of observed activity for one aircraft.

But the stream is not guaranteed to arrive in perfect event-time order. Network delay, polling cadence and source timestamps can make arrival order differ from observation order.

### The solution: event time, watermarking and inactivity gaps

The Spark pipeline:

1. Reads JSON values from Kafka.
2. Parses them against the canonical flight-ping schema.
3. Converts the event timestamp to Spark timestamp type.
4. Applies a **10-minute event-time watermark**.
5. Filters records that lack the required aircraft, event-time or coordinate fields.
6. Deduplicates on the natural observation key: aircraft identifier, event time, latitude and longitude.
7. Groups each aircraft using a **15-minute inactivity session gap**.

The session aggregate includes the aircraft identifier, callsign, country, start and end times, ping count, maximum barometric altitude and average velocity.

The session identifier is derived from the aircraft identifier and session start.

### What the watermark actually means

A watermark is not a promise that all late data will be accepted. It is a policy that lets Spark manage state while tolerating events that arrive behind the latest event time. Events later than the configured delay may no longer update state; exact behaviour depends on the query and output mode.

For Airlytics, the 10-minute watermark bounds the late-data horizon used by the stateful stream operations. The 15-minute session gap defines when a period of activity can be considered inactive enough to close. These are two separate rules and should never be described as the same setting.

### Why sessions are not confirmed flight legs

A 15-minute gap is a modelling rule. It groups observed activity; it does not prove that a commercial flight departed, landed or travelled between two airports.

The project therefore uses the term **aircraft activity session** in explanatory text. Some repository model names retain the historical label `fact_flight_leg`, but the model represents a Spark-derived session, not a verified airport-to-airport flight leg.

This distinction protects the analytical layer from making claims the input cannot support.

---

## 6. Challenge four — creating a useful analytical layer without a cloud warehouse

### The challenge

A streaming pipeline is not complete just because it writes files. Analysts need stable tables, understandable definitions and a way to query historical output without running the streaming job again.

The project also has a hard constraint: the core workflow should not require paid cloud infrastructure.

### The solution: Parquet, DuckDB and dbt

Spark writes two separate Parquet outputs:

- **Bronze:** accepted individual position pings.
- **Silver:** completed aircraft activity sessions, emitted after the event-time session can close.

Each streaming sink has its own checkpoint directory. The checkpoint records query progress and state needed for recovery. It must be treated as part of the pipeline's operational state, not as a disposable temporary folder.

DuckDB can query Parquet directly. This avoids a separate database server for the local analytical workload. dbt Core with the DuckDB adapter then provides a structured SQL modelling layer.

The current mart aggregates sessions by operating date, callsign and origin country. It calculates session count, average session duration, average speed, maximum altitude and observed ping count.

### Why this model is intentionally conservative

The source observations do not provide a verified scheduled origin/destination pair. The mart therefore reports observed aircraft activity rather than manufacturing a route label.

The model's name `fact_route_agg` is historical and potentially misleading. Its current SQL groups activity by date, callsign and country; it does not reconstruct routes. A future cleanup should rename the model to something like `fact_daily_aircraft_activity` and align dashboard labels with that definition.

### Why Parquet is useful here

Parquet is a columnar file format. DuckDB can read one file, a list of files or a directory of Parquet files, and can push column projections and filters into scans. This makes the format a practical boundary between streaming processing and local analytical queries.

### Why not PostgreSQL or BigQuery?

- **DuckDB** fits a single-developer analytical workload with local files and SQL.
- **PostgreSQL** becomes more compelling when the application needs a shared server, concurrent transactional writes or multi-user operational serving.
- **BigQuery** is a managed cloud warehouse and conflicts with the project's no-paid-cloud requirement for the active runtime.

The choice is not that one database is universally better. It is that DuckDB best fits the project's current workload and cost constraint.

---

## 7. Challenge five — presenting data without overstating what it proves

### The challenge

A dashboard can make uncertain data look authoritative. A map marker is a current observation, not a full trajectory. A nearby airport is not proof of an arrival. An aircraft disappearing from one snapshot is not proof of a landing.

### The solution

The Streamlit dashboard distinguishes the live OpenSky snapshot from curated local analytical data. The dashboard provider has methods for reading curated flight-session and activity marts from DuckDB/dbt. The live snapshot path is a separate source call.

Synthetic corridor data is available only through an explicit source selection and is labelled as synthetic. It should never be mixed silently with live-source metrics.

Airport-event inference is intentionally disabled in the dashboard. The repository includes airport reference data and proximity calculations, but proximity alone is not sufficient evidence of a takeoff or landing.

### Evidence hierarchy

| Claim | What would support it | Current presentation rule |
|---|---|---|
| Aircraft was observed at a position | A valid source state vector and timestamp | May be shown as an observation |
| Aircraft had a period of observed activity | Multiple accepted pings grouped by Spark session rules | Call it an activity session |
| Aircraft was near a reference airport | Coordinate-to-airport distance calculation | Call it proximity, not arrival |
| Aircraft landed at an airport | Validated trajectory / airport-event classifier and supporting evidence | Do not claim yet |
| Aircraft flew from airport A to airport B | Validated route reconstruction or trusted flight records | Do not claim yet |
| Pipeline is production reliable | Sustained live operation, recovery tests, monitoring and measured SLOs | Do not claim yet |

This is a core product decision: a smaller number of defensible metrics is more valuable than a dashboard full of confident but unsupported labels.

---

## 8. Engineering decisions and alternatives

| Decision | Selected approach | Why it fits | Trade-off |
|---|---|---|---|
| Event transport | Kafka in KRaft mode | Local, open-source, exposes event-log concepts | A local broker is not highly available |
| Stream engine | PySpark Structured Streaming | DataFrame API, event-time processing, stateful session windows | Heavier local resource footprint than a small custom consumer |
| Storage | Parquet | Portable columnar storage shared by Spark and DuckDB | File layout, small-file management and replay need care |
| Analytical engine | DuckDB | Embedded analytical SQL over local files | Not a shared multi-user database service |
| SQL modelling | dbt Core + dbt-duckdb | Versioned models, dependencies and tests | Requires adapter/profile configuration and SQL compatibility |
| Dashboard | Streamlit | Python-native way to inspect outputs | Not a production front-end architecture |
| Local services | Docker Compose | Reproducible broker environment with little operational overhead | Not a cluster scheduler |
| CI | GitHub Actions, controlled fixture data | Repeatable cross-component integration checks | Does not prove live API stability or production performance |

### Why not keep the earlier cloud architecture?

The repository's earlier design explored Google Cloud services and Apache Beam/Dataflow. That architecture is a legitimate managed-cloud pattern, but it introduces cloud resources and billing concerns.

The active local design replaces those services with Kafka, Spark, local Parquet, DuckDB and dbt. These are distinct architecture choices, not two sets of components running together.

---

## 9. Reliability, recovery and cost controls

### External API reliability

The API is an external dependency. Airlytics cannot guarantee its availability, coverage, response latency or quota. The ingestion client should use conservative polling, bounded retries and backoff, and should record empty responses separately from failures.

### Stream-processing recovery

Spark checkpoints are needed to recover streaming progress and state. The raw-ping and session outputs use separate checkpoint locations. Deleting a checkpoint or Kafka volume can change what is replayed and may result in duplicate output if the sink/replay path is not designed for idempotency.

### Exactly-once is not assumed

Kafka producer acknowledgements, retries and Spark checkpoints are not sufficient on their own to claim end-to-end exactly-once semantics. That claim would require testing the full failure and replay path, including uncertain producer acknowledgements, Spark restarts, checkpoint resets, replayed offsets and output reconciliation.

### Cost controls

The core pipeline uses local open-source software. No BigQuery, Dataflow, Pub/Sub, Dataproc, Cloud Run, managed Kafka or cloud storage is required for the active path.

The cost statement is precise: **no paid cloud infrastructure is required to run the core local project.** The machine still consumes CPU, memory, disk, electricity and network access. OpenSky has its own access rules, and GitHub-hosted Actions usage is subject to the account's included allowance and billing terms.

---

## 10. Validation: what the repository currently proves

The repository's CI integration workflow uses controlled Kafka fixture messages. It starts the local broker, runs the Spark job, waits for both Bronze output and a closed Silver session, then builds dbt models and checks that the dashboard provider can read curated sessions and activity aggregates.

That provides evidence for component integration under deterministic test conditions.

| Validation area | Evidence in the repository | What it does not prove |
|---|---|---|
| Ingestion parsing | Unit tests for model parsing and poller behaviour | Long-running live API availability |
| Kafka publishing | Producer tests and keyed event publishing | Multi-broker failover |
| Spark processing | Tests for streaming transforms and fixture-driven integration | Production throughput or latency |
| Bronze / Silver output | CI checks for Parquet files and a closed session | Long-term storage reliability |
| dbt / DuckDB | CI builds marts from test outputs | Large-scale warehouse performance |
| Dashboard read-back | CI asserts curated sessions and activity rows are readable | Public dashboard uptime or user adoption |

### Evidence still needed for a stronger operational claim

1. A documented manual run against the live OpenSky API, within current access limits.
2. A capture of source timestamp, capture time, HTTP status and record counts.
3. A measured run duration, input count, accepted count and rejected count.
4. Spark query-progress evidence: input rows, processed rows, batch duration and state size.
5. Restart/recovery tests with preserved checkpoints.
6. A duplicate/replay test that checks whether the final Parquet and dbt outputs remain correct.
7. Real screenshots from the local dashboard with the data source and capture time visible.

Until those measurements exist, the case study should show evidence slots or explicit empty states—not made-up throughput, latency, accuracy or savings numbers.

---

## 11. Lessons learned

### 1. Source semantics are part of the data model

A field is not just a value. It has a meaning, a timestamp and a set of conditions under which it is present. Mapping the API correctly is the first data-quality control.

### 2. Event time and processing time answer different questions

Event time describes when the observation belongs in the aircraft timeline. Ingestion time describes when the platform received it. Keeping both makes freshness and lateness measurable.

### 3. Sessionization is a business rule, not a physical truth

A 15-minute inactivity gap is a chosen rule for grouping observations. It is useful for analytics, but it must not be mistaken for proof of a real-world flight boundary.

### 4. A dead-letter topic needs an operating process

Quarantining bad records is only the beginning. A useful system also measures, inspects and resolves them.

### 5. Reproducibility is a form of reliability

A deterministic local integration test gives reviewers a repeatable way to inspect the data path. It does not replace live validation, but it makes changes easier to test and failures easier to reproduce.

### 6. Honest scope improves analytical trust

The project is stronger when it says “observed activity session” instead of “confirmed route” where the evidence does not support a route.

---

## 12. Roadmap

### Priority 1 — strengthen evidence

- Run a bounded live-source validation and save the run metadata.
- Capture genuine dashboard screenshots from the local environment.
- Export actual DuckDB/dbt activity rows for the case-study chart.
- Publish test results and exact commands used to reproduce them.

### Priority 2 — strengthen correctness

- Preserve a raw source-observation layer before position-specific validation.
- Add schema-version handling and explicit rejected-record metrics.
- Test duplicate delivery, restart, checkpoint recovery and replay.
- Confirm output idempotency or add a deterministic reconciliation strategy.
- Rename historical route/flight-leg labels where the model is actually an activity session.

### Priority 3 — strengthen operations

- Expose poll latency, HTTP status, accepted/rejected counts and API retry metrics.
- Capture Spark streaming progress and batch-level metrics.
- Track DLQ volume and define a replay procedure.
- Measure local CPU, memory and disk use during a sustained run.

### Priority 4 — expand aviation analytics carefully

- Validate trajectory-based airport-event inference against trusted reference data.
- Separate airport proximity, ground-position observations and confirmed airport events.
- Consider historical flight/track sources where permitted and appropriate.
- Only introduce origin/destination route modelling when the source and validation method support it.

---

## Conclusion

Airlytics demonstrates a practical data engineering pattern: collect external observations, normalize them into events, decouple the pipeline with Kafka, process them using event time, store the results in Parquet, model them with SQL and make them explorable through a dashboard.

The important engineering work happens between the API response and the final chart. It involves data contracts, timestamps, null handling, deduplication, state management, replay, modelling choices and careful claims about what the data can prove.

The result is a local-first platform that can be inspected and tested without a paid cloud deployment. Its next step is not to add more technologies for the sake of a longer stack. It is to produce stronger live-run evidence, validate recovery behaviour and improve the semantics of its analytical models.

---

## References and further reading

1. **Project presentation reference:** Project Management Institute, *Ontario Power Generation and the PMO: Setting up Megaprojects for Success*. The structure of this report follows the case-study pattern of context, challenge, response, evidence, lessons and forward-looking recommendations.  
   https://www.pmi.org/-/media/pmi/documents/public/pdf/case-study/ontario-power-generation_case-study.pdf

2. **OpenSky Network — API documentation.** State-vector structure, field definitions, timestamps, nullability, API limitations and access rules.  
   https://openskynetwork.github.io/opensky-api/rest.html

3. **OpenSky Network — API overview and data semantics.** Explains what a state vector represents and the limits of what can be inferred from the live API.  
   https://openskynetwork.github.io/opensky-api/

4. **Apache Kafka documentation.** Topics, partitions, keys, ordering and consumer parallelism.  
   https://kafka.apache.org/documentation/

5. **Apache Spark 3.5 Structured Streaming guide.** Event-time processing, watermarks, late data, streaming deduplication and stateful processing.  
   https://spark.apache.org/docs/3.5.7/structured-streaming-programming-guide.html

6. **DuckDB — Parquet documentation.** Reading Parquet files, directory scans and analytical pushdown.  
   https://duckdb.org/docs/data/parquet

7. **OpenSky Network — FAQ.** Scope and limitations of ADS-B-derived information, including the distinction from commercial schedules and passenger data.  
   https://opensky-network.org/about/faq

---

## Repository implementation map

| Concern | Repository location |
|---|---|
| Polling and API interaction | `ingest/poller.py` |
| Canonical event schema and validation | `ingest/models.py` |
| Kafka publishing | `ingest/kafka_producer.py` |
| Snapshot comparison | `ingest/snapshot_comparator.py` |
| Spark parsing, watermarking and sessions | `spark/streaming_pipeline.py` |
| Spark schema | `spark/schemas.py` |
| dbt staging and marts | `dbt_airlytics/models/` |
| Dashboard and data provider | `dashboard/` |
| Deterministic integration workflow | `.github/workflows/ci.yml` |
| Real chart export for the case study | `scripts/export_case_study_data.py` |
| Architecture decisions | `DECISIONS.md` |

**Status note:** This report describes the active local architecture and the evidence present in the repository branch. It does not certify production readiness, high availability, flight-safety use, confirmed route reconstruction or measured service-level objectives.
