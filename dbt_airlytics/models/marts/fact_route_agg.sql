{{ config(materialized='table') }}

-- ADS-B positions do not contain scheduled origin/destination airport IDs.
-- Report aircraft activity by day and callsign instead of inventing routes.
SELECT
    CAST(session_start AS DATE) AS operating_date,
    COALESCE(callsign, 'UNKNOWN') AS callsign,
    origin_country,
    COUNT(*) AS session_count,
    ROUND(AVG(duration_minutes), 1) AS avg_session_minutes,
    ROUND(AVG(avg_velocity_ms), 1) AS avg_speed_mps,
    MAX(max_altitude_m) AS max_altitude_m,
    SUM(ping_count) AS observed_ping_count
FROM {{ ref('fact_flight_leg') }}
GROUP BY operating_date, callsign, origin_country
