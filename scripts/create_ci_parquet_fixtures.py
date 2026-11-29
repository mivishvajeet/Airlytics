"""Create deterministic local Parquet fixtures for dbt integration tests."""

from pathlib import Path
import duckdb

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "bronze" / "flight-pings"
SESSIONS = ROOT / "data" / "silver" / "aircraft-sessions"
RAW.mkdir(parents=True, exist_ok=True)
SESSIONS.mkdir(parents=True, exist_ok=True)

with duckdb.connect(":memory:") as con:
    con.execute(f"""
        COPY (
            SELECT
                'ci-message-1'::VARCHAR AS message_id,
                current_timestamp AS ingest_timestamp,
                current_timestamp AS event_timestamp,
                epoch(current_timestamp)::BIGINT AS event_time_epoch,
                '40001f'::VARCHAR AS icao24,
                'BAW123'::VARCHAR AS callsign,
                'United Kingdom'::VARCHAR AS origin_country,
                -0.45::DOUBLE AS longitude,
                51.47::DOUBLE AS latitude,
                2500.0::DOUBLE AS baro_altitude,
                false AS on_ground,
                150.0::DOUBLE AS velocity,
                180.0::DOUBLE AS true_track,
                1.0::DOUBLE AS vertical_rate,
                2500.0::DOUBLE AS geo_altitude,
                '1234'::VARCHAR AS squawk,
                false AS spi,
                0::INTEGER AS position_source
        ) TO '{RAW / "part-00000.parquet"}' (FORMAT PARQUET)
    """)
    con.execute(f"""
        COPY (
            SELECT
                'ci-leg-1'::VARCHAR AS flight_leg_id,
                '40001f'::VARCHAR AS icao24,
                'BAW123'::VARCHAR AS callsign,
                'United Kingdom'::VARCHAR AS origin_country,
                current_timestamp - INTERVAL '5 minutes' AS session_start,
                current_timestamp AS session_end,
                5.0::DOUBLE AS duration_minutes,
                2::BIGINT AS ping_count,
                9000.0::DOUBLE AS max_altitude_m,
                150.0::DOUBLE AS avg_velocity_ms
        ) TO '{SESSIONS / "part-00000.parquet"}' (FORMAT PARQUET)
    """)
