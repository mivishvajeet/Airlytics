{{ config(materialized='view') }}

-- Single source of truth synced from reference/airports.csv via dbt seed.
-- Proximity to an airport does not establish a takeoff, landing, origin, or destination.
SELECT
    TRIM(ident) AS ident,
    TRIM(name) AS name,
    TRIM(iso_country) AS iso_country,
    CAST(latitude_deg AS DOUBLE) AS latitude_deg,
    CAST(longitude_deg AS DOUBLE) AS longitude_deg
FROM {{ ref('airports') }}
WHERE ident IS NOT NULL
  AND latitude_deg IS NOT NULL
  AND longitude_deg IS NOT NULL
