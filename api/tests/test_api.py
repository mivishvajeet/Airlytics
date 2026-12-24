"""Unit and contract tests for Airlytics FastAPI v1."""

from __future__ import annotations

import os
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import duckdb
from fastapi.testclient import TestClient

from api import deps
from api.main import create_app


def _ping(
    icao24: str,
    callsign: str,
    velocity: float | None,
    baro_alt: float | None,
    on_ground: bool,
    country: str = "Netherlands",
):
    return SimpleNamespace(
        message_id=f"msg-{icao24}",
        icao24=icao24,
        callsign=callsign,
        origin_country=country,
        latitude=52.31,
        longitude=4.77,
        baro_altitude=baro_alt,
        geo_altitude=None,
        velocity=velocity,
        true_track=90.0,
        vertical_rate=0.0,
        on_ground=on_ground,
        squawk="1000",
        spi=False,
        position_source=0,
        event_timestamp="2026-12-24T05:00:00+00:00",
        ingest_timestamp="2026-12-24T05:00:01+00:00",
    )


class TestAirlyticsApi(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "airlytics.duckdb")
        os.environ["DUCKDB_PATH"] = self.db_path
        os.environ["DBT_MART_SCHEMA"] = "main_marts"
        os.environ["SNAPSHOT_STATE_DB"] = os.path.join(self.tmp.name, "missing.sqlite")
        os.environ["SPARK_HEARTBEAT_PATH"] = os.path.join(self.tmp.name, "spark_hb.json")
        os.environ["KAFKA_BOOTSTRAP_SERVERS"] = "127.0.0.1:1"
        os.environ["RAW_PARQUET_PATH"] = os.path.join(self.tmp.name, "bronze")
        os.environ["SESSION_PARQUET_PATH"] = os.path.join(self.tmp.name, "silver")
        deps.get_app_settings.cache_clear()
        deps.get_airports_catalog.cache_clear()
        deps.get_snapshot_service.cache_clear()
        self.client = TestClient(create_app())

    def tearDown(self):
        self.tmp.cleanup()
        for key in (
            "DUCKDB_PATH",
            "DBT_MART_SCHEMA",
            "SNAPSHOT_STATE_DB",
            "SPARK_HEARTBEAT_PATH",
            "KAFKA_BOOTSTRAP_SERVERS",
            "RAW_PARQUET_PATH",
            "SESSION_PARQUET_PATH",
        ):
            os.environ.pop(key, None)
        deps.get_app_settings.cache_clear()
        deps.get_airports_catalog.cache_clear()
        deps.get_snapshot_service.cache_clear()

    def test_overview_computes_airborne_only_average_speed(self):
        # Airborne speeds: 100 m/s and 200 m/s -> mean 150 m/s = 291.6 kts
        # Ground speed: 5 m/s must NOT pollute avg_airborne_speed_kts
        poll_result = SimpleNamespace(
            status_code=200,
            valid_pings=[
                _ping("484101", "KLM101", 100.0, 5000.0, False, "Netherlands"),
                _ping("484102", "BAW202", 200.0, 10500.0, False, "United Kingdom"),
                _ping("484103", "DLH303", 5.0, 0.0, True, "Germany"),
            ],
            total_states_received=4,
            deadletter_records=[{"reason": "missing_coordinates"}],
            api_latency_ms=112.4,
        )
        with patch("api.services.snapshot_service.OpenSkyPoller") as poller_cls:
            poller_cls.return_value.poll_cycle.return_value = poll_result
            resp = self.client.get("/api/v1/overview")

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["observed_airborne"], 2)
        self.assertEqual(body["observed_on_ground"], 1)
        self.assertAlmostEqual(body["avg_airborne_speed_kts"], 291.6, places=1)
        self.assertIsNone(body["closed_sessions"])
        self.assertEqual(body["provenance"]["snapshot"], "opensky_live")
        self.assertEqual(body["provenance"]["warehouse"], "unavailable")
        self.assertEqual(body["deadletter_count"], 1)

        stages = {s["id"]: s["state"] for s in body["pipeline_health"]}
        self.assertEqual(stages["opensky"], "healthy")
        self.assertEqual(stages["kafka"], "offline")
        self.assertEqual(stages["spark"], "not_built")
        self.assertEqual(stages["warehouse"], "not_built")

    def test_overview_handles_opensky_failure_honestly(self):
        poll_result = SimpleNamespace(
            status_code=503,
            valid_pings=[],
            total_states_received=0,
            deadletter_records=[],
            api_latency_ms=0.0,
        )
        with patch("api.services.snapshot_service.OpenSkyPoller") as poller_cls:
            poller_cls.return_value.poll_cycle.return_value = poll_result
            resp = self.client.get("/api/v1/overview")

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertIsNone(body["observed_airborne"])
        self.assertIsNone(body["avg_airborne_speed_kts"])
        self.assertEqual(body["provenance"]["snapshot"], "unavailable")
        self.assertEqual(body["recent_observations"], [])
        self.assertIn("503", body["snapshot_error"])

    def test_overview_reads_real_duckdb_marts(self):
        with duckdb.connect(self.db_path) as con:
            con.execute("CREATE SCHEMA main_marts")
            con.execute(
                """
                CREATE TABLE main_marts.fact_flight_leg AS
                SELECT 'leg-1' AS flight_leg_id, '484101' AS icao24, 'KLM101' AS callsign,
                       'Netherlands' AS origin_country, TIMESTAMP '2026-12-23 10:00:00' AS session_start,
                       TIMESTAMP '2026-12-23 10:18:00' AS session_end, 18.0 AS duration_minutes,
                       12 AS ping_count, 9500.0 AS max_altitude_m, 210.0 AS avg_velocity_ms
                """
            )
            con.execute(
                """
                CREATE TABLE main_marts.fact_route_agg AS
                SELECT DATE '2026-12-23' AS operating_date, 'KLM101' AS callsign,
                       'Netherlands' AS origin_country, 1 AS session_count,
                       18.0 AS avg_session_minutes, 210.0 AS avg_speed_mps,
                       9500.0 AS max_altitude_m, 12 AS observed_ping_count
                """
            )

        poll_result = SimpleNamespace(
            status_code=200,
            valid_pings=[_ping("484101", "KLM101", 210.0, 9500.0, False)],
            total_states_received=1,
            deadletter_records=[],
            api_latency_ms=80.0,
        )
        with patch("api.services.snapshot_service.OpenSkyPoller") as poller_cls:
            poller_cls.return_value.poll_cycle.return_value = poll_result
            resp = self.client.get("/api/v1/overview")

        body = resp.json()
        self.assertEqual(body["closed_sessions"], 1)
        self.assertEqual(body["provenance"]["warehouse"], "duckdb_dbt")
        self.assertEqual(len(body["activity_series"]), 1)
        self.assertEqual(body["activity_series"][0]["observed_ping_count"], 12)

    def test_aircraft_filter_and_validation(self):
        poll_result = SimpleNamespace(
            status_code=200,
            valid_pings=[
                _ping("484101", "KLM101", 200.0, 10000.0, False, "Netherlands"),
                _ping("484102", "BAW202", 5.0, 0.0, True, "United Kingdom"),
            ],
            total_states_received=2,
            deadletter_records=[],
            api_latency_ms=65.0,
        )
        with patch("api.services.snapshot_service.OpenSkyPoller") as poller_cls:
            poller_cls.return_value.poll_cycle.return_value = poll_result
            r = self.client.get("/api/v1/aircraft?status=airborne&q=KLM")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.json()["total"], 1)
            self.assertEqual(r.json()["items"][0]["icao24"], "484101")
            self.assertEqual(
                r.json()["available_countries"], ["Netherlands", "United Kingdom"]
            )

            bad_bbox = self.client.get("/api/v1/aircraft?bbox=invalid")
            self.assertEqual(bad_bbox.status_code, 400)

            bad_icao = self.client.get("/api/v1/aircraft/not-hex")
            self.assertEqual(bad_icao.status_code, 400)

    def test_airports_endpoint_reads_reference_csv(self):
        resp = self.client.get("/api/v1/airports?continent=EU")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["provenance"], "reference_csv")
        self.assertGreaterEqual(body["total"], 7)

    def test_airspace_density_aggregates_real_cells(self):
        poll_result = SimpleNamespace(
            status_code=200,
            valid_pings=[
                _ping("484101", "KLM101", 200.0, 10000.0, False),
                _ping("484102", "KLM102", 210.0, 10500.0, False),
                _ping("484103", "DLH303", 5.0, 0.0, True),
            ],
            total_states_received=3,
            deadletter_records=[],
            api_latency_ms=55.0,
        )
        with patch("api.services.snapshot_service.OpenSkyPoller") as poller_cls:
            poller_cls.return_value.poll_cycle.return_value = poll_result
            resp = self.client.get("/api/v1/airspace/density?cell_size=1.0")

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["total_aircraft"], 3)
        self.assertEqual(body["provenance"], "opensky_live")
        self.assertEqual(len(body["cells"]), 1)
        self.assertEqual(body["cells"][0]["airborne_count"], 2)
        self.assertEqual(body["cells"][0]["ground_count"], 1)

    def test_traffic_analytics_and_replay_empty(self):
        poll_result = SimpleNamespace(
            status_code=200,
            valid_pings=[
                _ping("484101", "KLM101", 210.0, 9500.0, False, "Netherlands"),
                _ping("484102", "BAW202", 5.0, 0.0, True, "United Kingdom"),
            ],
            total_states_received=2,
            deadletter_records=[],
            api_latency_ms=42.0,
        )
        with patch("api.services.snapshot_service.OpenSkyPoller") as poller_cls:
            poller_cls.return_value.poll_cycle.return_value = poll_result
            resp = self.client.get("/api/v1/analytics/traffic")

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(len(body["speed_vs_altitude"]), 1)
        self.assertEqual(body["position_sources"][0]["label"], "ADS-B")
        self.assertEqual(len(body["field_completeness"]), 8)
        self.assertEqual(body["provenance"]["warehouse"], "unavailable")

        replay = self.client.get("/api/v1/analytics/replay")
        self.assertEqual(replay.status_code, 200)
        self.assertFalse(replay.json()["available"])
        self.assertEqual(replay.json()["records"], [])

    def test_health_reports_real_kafka_spark_and_sqlite_states(self):
        import json
        import sqlite3
        from contextlib import closing
        from datetime import datetime, timezone, timedelta

        hb_path = os.environ["SPARK_HEARTBEAT_PATH"]
        with open(hb_path, "w", encoding="utf-8") as fh:
            json.dump({
                "status": "running",
                "updated_at_utc": datetime.now(timezone.utc).isoformat(),
                "queries": [{"name": "sessions", "is_active": True, "num_input_rows": 42, "last_event_time": "2026-12-24T05:00:00Z"}],
            }, fh)

        sqlite_path = os.environ["SNAPSHOT_STATE_DB"]
        with closing(sqlite3.connect(sqlite_path)) as con:
            con.execute("CREATE TABLE aircraft_observation_state (icao24 TEXT PRIMARY KEY)")
            con.execute("INSERT INTO aircraft_observation_state VALUES ('484101'), ('484102')")
            con.execute("CREATE TABLE snapshot_event_outbox (event_id TEXT PRIMARY KEY, published_at TEXT)")
            con.execute("INSERT INTO snapshot_event_outbox VALUES ('e1', NULL)")
            con.commit()

        resp = self.client.get("/api/v1/system/health")
        self.assertEqual(resp.status_code, 200)
        stages = {s["id"]: s for s in resp.json()["stages"]}
        self.assertEqual(stages["kafka"]["state"], "offline")
        self.assertEqual(stages["spark"]["state"], "healthy")
        self.assertEqual(stages["spark"]["records_processed"], 42)
        self.assertEqual(stages["ingest_state"]["state"], "healthy")
        self.assertEqual(stages["ingest_state"]["records_processed"], 2)
        self.assertEqual(stages["ingest_state"]["records_failed"], 1)

        # Verify stale heartbeat degrades honestly
        with open(hb_path, "w", encoding="utf-8") as fh:
            json.dump({
                "status": "running",
                "updated_at_utc": (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat(),
                "queries": [{"name": "sessions", "is_active": True, "num_input_rows": 42}],
            }, fh)
        stale_resp = self.client.get("/api/v1/system/health")
        stale_stages = {s["id"]: s["state"] for s in stale_resp.json()["stages"]}
        self.assertEqual(stale_stages["spark"], "degraded")

    def test_spark_checkpoint_offset_parsing_and_lag(self):
        import json
        from pathlib import Path
        from api.services.warehouse_service import _compute_lag, _read_spark_checkpoint_offsets

        cp = Path(self.tmp.name) / "cp" / "offsets"
        cp.mkdir(parents=True)
        (cp / "42").write_text(
            "v1\n"
            + json.dumps({"batchWatermarkMs": 1798091428000})
            + "\n"
            + json.dumps({"raw-flight-pings": {"0": 100, "1": 120, "2": 80}}),
            encoding="utf-8",
        )
        committed, wm = _read_spark_checkpoint_offsets(cp.parent, "raw-flight-pings")
        self.assertEqual(committed, {0: 100, 1: 120, 2: 80})
        self.assertIsNotNone(wm)
        self.assertEqual(_compute_lag({0: 105, 1: 120, 2: 83}, committed), 8)


if __name__ == "__main__":
    unittest.main()
