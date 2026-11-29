# Case-study evidence assets

The interactive case study is a static page. Real analytical chart data is generated from the local DuckDB/dbt mart; it is not committed automatically.

## Export the real chart data

From the repository root, after Kafka/Spark have produced closed Silver sessions and dbt has built the marts:

```bash
make dbt
python scripts/export_case_study_data.py
```

Then open the page through a local static server from the case-study directory:

```bash
cd case-study
python -m http.server 8000
```

Visit http://localhost:8000. The chart reads generated/activity.json.

The export script reads DUCKDB_PATH and DBT_MART_SCHEMA using the same defaults as the dashboard. It exports daily session counts, distinct callsigns and observed ping counts from fact_route_agg. It does not fabricate values. If the mart is missing or empty, the page reports that state rather than drawing a synthetic chart.

## Genuine dashboard screenshots

Screenshots must be captured from a real local dashboard run; do not use mockups or generated UI as evidence.

1. Start the local Kafka/Spark pipeline and wait for at least one session to close under the event-time watermark.
2. Run make dbt and confirm the DuckDB marts contain rows.
3. Start the dashboard with make dashboard.
4. Capture:
   - dashboard-live-snapshot.png: live snapshot/map view, showing selected source and capture time.
   - dashboard-curated-sessions.png: curated sessions view with real rows.
   - dashboard-daily-activity.png: daily activity mart view with real values.
5. Save the images in this directory.

If the live API or curated mart is empty, capture the actual empty state and label it honestly. Do not substitute synthetic data without clearly identifying it as synthetic.

Generated JSON and screenshots are local evidence artifacts. Review them for sensitive information before committing or publishing.
