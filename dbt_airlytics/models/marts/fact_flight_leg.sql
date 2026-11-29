{{ config(materialized='table') }}

-- Spark owns event-time sessionization and watermarking. dbt must not
-- independently reconstruct flight sessions from a finite Parquet snapshot.
SELECT
    flight_leg_id,
    icao24,
    callsign,
    origin_country,
    CAST(session_start AS TIMESTAMP) AS session_start,
    CAST(session_end AS TIMESTAMP) AS session_end,
    CAST(duration_minutes AS DOUBLE) AS duration_minutes,
    CAST(ping_count AS BIGINT) AS ping_count,
    CAST(max_altitude_m AS DOUBLE) AS max_altitude_m,
    CAST(avg_velocity_ms AS DOUBLE) AS avg_velocity_ms
FROM read_parquet('{{ env_var("SESSION_PARQUET_PATH", "data/silver/aircraft-sessions") }}/**/*.parquet', union_by_name=true)
WHERE flight_leg_id IS NOT NULL
  AND session_start IS NOT NULL
  AND session_end IS NOT NULL
