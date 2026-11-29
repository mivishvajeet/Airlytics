-- Staging must contain no duplicate natural observation keys.
SELECT icao24, event_timestamp, latitude, longitude, COUNT(*) AS duplicate_count
FROM {{ ref('stg_raw_pings') }}
GROUP BY icao24, event_timestamp, latitude, longitude
HAVING COUNT(*) > 1
