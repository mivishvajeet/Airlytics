-- Sessions must be non-negative and cannot exceed the 24-hour safety bound.
SELECT flight_leg_id, icao24, session_start, session_end, duration_minutes
FROM {{ ref('fact_flight_leg') }}
WHERE duration_minutes < 0
   OR duration_minutes > 1440
   OR session_end < session_start
