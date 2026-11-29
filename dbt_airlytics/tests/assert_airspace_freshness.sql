-- DuckDB-compatible freshness assertion.
WITH latest_ping AS (SELECT MAX(event_timestamp) AS max_event_timestamp FROM {{ ref('stg_raw_pings') }})
SELECT * FROM latest_ping
WHERE max_event_timestamp IS NOT NULL
  AND date_diff('minute', max_event_timestamp, current_timestamp) > 10
