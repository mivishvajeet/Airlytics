"""Unit tests for the live telemetry and DuckDB-backed dashboard provider."""

import os
import tempfile
import unittest

import duckdb

from dashboard.data_provider import (
    DashboardDataProvider,
    find_nearest_airport,
    haversine_km,
    PANDAS_AVAILABLE,
)


class TestDashboardDataProvider(unittest.TestCase):
    def setUp(self):
        self.provider = DashboardDataProvider()
        self.tmp = tempfile.TemporaryDirectory()
        self.database_path = os.path.join(self.tmp.name, "airlytics.duckdb")
        os.environ["DUCKDB_PATH"] = self.database_path
        os.environ["DBT_MART_SCHEMA"] = "main_marts"

    def tearDown(self):
        self.tmp.cleanup()
        os.environ.pop("DUCKDB_PATH", None)
        os.environ.pop("DBT_MART_SCHEMA", None)

    def test_haversine_calculation(self):
        dist = haversine_km(51.4700, -0.4543, 49.0097, 2.5479)
        self.assertAlmostEqual(dist, 348.0, delta=15.0)

    def test_find_nearest_airport_match(self):
        res = find_nearest_airport(51.475, -0.460, max_dist_km=10.0)
        self.assertIsNotNone(res)
        self.assertEqual(res[0], "EGLL")
        self.assertLess(res[2], 5.0)

    def test_find_nearest_airport_out_of_range(self):
        self.assertIsNone(find_nearest_airport(30.0, -40.0, max_dist_km=10.0))

    def test_synthetic_pings_are_explicitly_tagged(self):
        data = self.provider.get_synthetic_pings(count=5)
        self.assertEqual(len(data), 5)
        sample = data.iloc[0] if PANDAS_AVAILABLE else data[0]
        self.assertEqual(sample["data_source"], "SYNTHETIC DEMO")

    def test_no_duckdb_mart_returns_empty_curated_frames(self):
        legs = self.provider.get_curated_flight_legs()
        activity = self.provider.get_route_aggregates()
        self.assertTrue(legs.empty)
        self.assertTrue(activity.empty)

    def test_curated_sessions_are_loaded_from_duckdb(self):
        with duckdb.connect(self.database_path) as con:
            con.execute("CREATE SCHEMA main_marts")
            con.execute("""
                CREATE TABLE main_marts.fact_flight_leg AS
                SELECT
                    'leg-1' AS flight_leg_id,
                    '484163' AS icao24,
                    'KLM123' AS callsign,
                    'Netherlands' AS origin_country,
                    TIMESTAMP '2026-11-29 10:00:00' AS session_start,
                    TIMESTAMP '2026-11-29 10:08:00' AS session_end,
                    8.0 AS duration_minutes,
                    4 AS ping_count,
                    9000.0 AS max_altitude_m,
                    150.0 AS avg_velocity_ms
            """)
            con.execute("""
                CREATE TABLE main_marts.fact_route_agg AS
                SELECT
                    DATE '2026-11-29' AS operating_date,
                    'KLM123' AS callsign,
                    'Netherlands' AS origin_country,
                    1 AS session_count,
                    8.0 AS avg_session_minutes,
                    150.0 AS avg_speed_mps,
                    9000.0 AS max_altitude_m,
                    4 AS observed_ping_count
            """)

        legs = self.provider.get_curated_flight_legs()
        activity = self.provider.get_route_aggregates()
        self.assertEqual(len(legs), 1)
        self.assertEqual(legs.iloc[0]["flight_leg_id"], "leg-1")
        self.assertEqual(legs.iloc[0]["data_source"], "DuckDB / dbt")
        self.assertEqual(len(activity), 1)
        self.assertEqual(activity.iloc[0]["session_count"], 1)


if __name__ == "__main__":
    unittest.main()
