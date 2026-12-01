# Airlytics Interactive Case Study

A standalone, responsive case-study page explaining the Airlytics data engineering project.

## Preview locally

For a text-only preview, open index.html in a browser. To load a generated analytical chart, serve this directory over HTTP:

```bash
cd case-study
python -m http.server 8000
```

Then visit http://localhost:8000.

## Export real analytical data

After the local Spark pipeline has produced closed Silver sessions and dbt has built the marts, run from the repository root:

```bash
make dbt
python scripts/export_case_study_data.py
```

The export reads DuckDB/dbt fact_route_agg using DUCKDB_PATH and DBT_MART_SCHEMA. It writes case-study/generated/activity.json. The page reads that file and plots daily completed-session counts. If the database, mart or rows are unavailable, it shows an explicit empty state rather than invented values.

## Case-study documents

- [Interactive engineering case study](index.html) — visual, browser-based presentation.
- [Technical deep dive](technical-deep-dive.md) — researched written report covering architecture, source semantics, design decisions, reliability, validation, limitations and roadmap.

## What's included

- Interactive architecture explorer
- Click-through illustrative data transformation examples
- Daily activity chart populated from a local DuckDB/dbt export
- Switchable bar/line chart
- CI validation timeline based on the verified deterministic integration workflow
- Implemented-versus-next milestones
- Responsive layout and reduced-motion support

## Screenshots and evidence

See EVIDENCE.md for instructions to capture genuine screenshots from a local Streamlit dashboard run. No mock screenshots or generated operational metrics are included.

## Data integrity note

The transformation JSON examples are illustrative UI examples. The activity chart is different: it requires a local export from the actual DuckDB/dbt mart. Neither is presented as a live OpenSky feed. The case study distinguishes the dashboard's live snapshot map from curated DuckDB/dbt outputs.

## Hosting

This is a static site and can be hosted on GitHub Pages or any static web host. Hosting is not configured by this folder; the page can also be previewed locally.

Repository: https://github.com/mivishvajeet/Airlytics
