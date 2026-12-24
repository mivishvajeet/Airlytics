-- DuckDB-compatible freshness assertion (compare naive UTC event_timestamp against UTC now).
WITH latest_ping AS (SELECT MAX(event_timestamp) AS max_event_timestamp FROM {{ ref('stg_raw_pings') }})
SELECT * FROM latest_ping
WHERE max_event_timestamp IS NOT NULL
  AND date_diff('minute', max_event_timestamp, current_timestamp AT TIME ZONE 'UTC') > 10
