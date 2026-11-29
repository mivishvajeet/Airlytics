{{ config(materialized='table') }}

-- No confirmed airport event is produced from a single ADS-B position.
-- Keep this mart empty until a trajectory-based event classifier is designed
-- and validated against sufficient consecutive observations.
SELECT
    CAST(NULL AS VARCHAR) AS event_id,
    CAST(NULL AS VARCHAR) AS airport_ident,
    CAST(NULL AS VARCHAR) AS airport_name,
    CAST(NULL AS VARCHAR) AS event_type,
    CAST(NULL AS VARCHAR) AS icao24,
    CAST(NULL AS TIMESTAMP) AS event_timestamp
WHERE FALSE
