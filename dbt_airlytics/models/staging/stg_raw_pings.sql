{{ config(materialized='view') }}

-- Spark writes one Parquet file set per micro-batch. DuckDB reads the complete
-- bronze dataset directly; no BigQuery external source is required.
WITH source AS (
    SELECT * FROM read_parquet('{{ env_var("RAW_PARQUET_PATH", "data/bronze/flight-pings") }}/**/*.parquet', union_by_name=true)
),
cleaned AS (
    SELECT
        message_id,
        CAST(ingest_timestamp AS TIMESTAMP) AS ingest_timestamp,
        CAST(event_timestamp AS TIMESTAMP) AS event_timestamp,
        CAST(event_time_epoch AS BIGINT) AS event_time_epoch,
        LOWER(TRIM(icao24)) AS icao24,
        NULLIF(UPPER(TRIM(callsign)), '') AS callsign,
        NULLIF(TRIM(origin_country), '') AS origin_country,
        CAST(longitude AS DOUBLE) AS longitude,
        CAST(latitude AS DOUBLE) AS latitude,
        CAST(baro_altitude AS DOUBLE) AS altitude_baro_m,
        COALESCE(on_ground, false) AS on_ground,
        CAST(velocity AS DOUBLE) AS velocity_ms,
        CAST(true_track AS DOUBLE) AS heading_deg,
        CAST(vertical_rate AS DOUBLE) AS vertical_rate_ms,
        CAST(geo_altitude AS DOUBLE) AS altitude_geom_m,
        squawk,
        COALESCE(spi, false) AS spi,
        position_source
    FROM source
    WHERE icao24 IS NOT NULL
      AND event_timestamp IS NOT NULL
      AND latitude BETWEEN -90 AND 90
      AND longitude BETWEEN -180 AND 180
)
SELECT * EXCLUDE (row_num)
FROM (
    SELECT *, ROW_NUMBER() OVER (
        PARTITION BY icao24, event_timestamp, latitude, longitude
        ORDER BY ingest_timestamp DESC
    ) AS row_num
    FROM cleaned
)
WHERE row_num = 1
