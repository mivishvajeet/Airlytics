{{ config(materialized='table') }}

SELECT
    ident,
    name,
    iso_country,
    latitude_deg,
    longitude_deg
FROM {{ ref('stg_airports') }}
