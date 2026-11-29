"""Unit tests for Spark parsing, deduplication, and aircraft sessionization."""

from datetime import datetime, timezone
import json
import unittest

from spark.schemas import FLIGHT_PING_SCHEMA, PYSPARK_AVAILABLE

if PYSPARK_AVAILABLE:
    from pyspark.sql import SparkSession
    from spark.streaming_pipeline import parse_and_watermark_pings, sessionize_flight_legs


class TestSparkStreamingPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if PYSPARK_AVAILABLE:
            cls.spark = (
                SparkSession.builder.master("local[2]")
                .appName("TestSparkAirlytics")
                .config("spark.sql.shuffle.partitions", "2")
                .config("spark.sql.session.timeZone", "UTC")
                .getOrCreate()
            )

    @classmethod
    def tearDownClass(cls):
        if PYSPARK_AVAILABLE and hasattr(cls, "spark"):
            cls.spark.stop()

    def _raw_kafka_frame(self, records):
        if not PYSPARK_AVAILABLE:
            self.skipTest("pyspark is not installed in test environment")
        return self.spark.createDataFrame(
            [(json.dumps(record),) for record in records], ["value"]
        )

    @staticmethod
    def _ping(message_id, event_time, latitude, longitude, velocity, altitude):
        return {
            "message_id": message_id,
            "ingest_timestamp": datetime.now(timezone.utc).isoformat(),
            "event_timestamp": event_time,
            "event_time_epoch": 1795946400,
            "icao24": "40001f",
            "callsign": "BAW123",
            "origin_country": "United Kingdom",
            "longitude": longitude,
            "latitude": latitude,
            "baro_altitude": altitude,
            "on_ground": False,
            "velocity": velocity,
            "true_track": 180.0,
            "vertical_rate": 1.0,
            "geo_altitude": altitude,
            "squawk": "1234",
            "spi": False,
            "position_source": 0,
        }

    def test_schema_availability(self):
        if not PYSPARK_AVAILABLE:
            self.skipTest("pyspark is not installed in test environment")
        self.assertIsNotNone(FLIGHT_PING_SCHEMA)
        field_names = [field.name for field in FLIGHT_PING_SCHEMA.fields]
        for name in ["message_id", "icao24", "event_timestamp", "latitude", "longitude"]:
            self.assertIn(name, field_names)

    def test_sessionize_flight_legs_from_kafka_json_values(self):
        if not PYSPARK_AVAILABLE:
            self.skipTest("pyspark is not installed in test environment")
        records = [
            self._ping("m1", "2026-11-08T12:00:00+00:00", 51.47, -0.45, 150.0, 2500.0),
            self._ping("m2", "2026-11-08T12:08:00+00:00", 51.52, -0.25, 190.0, 3800.0),
        ]
        parsed = parse_and_watermark_pings(self._raw_kafka_frame(records))
        sessions = sessionize_flight_legs(parsed, gap_duration="15 minutes")
        result = sessions.collect()
        self.assertEqual(len(result), 1)
        leg = result[0]
        self.assertEqual(leg.icao24, "40001f")
        self.assertEqual(leg.callsign, "BAW123")
        self.assertEqual(leg.ping_count, 2)
        self.assertEqual(leg.max_altitude_m, 3800.0)
        self.assertAlmostEqual(leg.avg_velocity_ms, 170.0, places=1)
        self.assertAlmostEqual(leg.duration_minutes, 8.0, places=1)

    def test_deduplicates_repolled_observation_with_new_message_id(self):
        if not PYSPARK_AVAILABLE:
            self.skipTest("pyspark is not installed in test environment")
        records = [
            self._ping("random-id-1", "2026-11-08T12:00:00+00:00", 51.47, -0.45, 150.0, 2500.0),
            self._ping("random-id-2", "2026-11-08T12:00:00+00:00", 51.47, -0.45, 150.0, 2500.0),
        ]
        parsed = parse_and_watermark_pings(self._raw_kafka_frame(records))
        self.assertEqual(parsed.count(), 1)


if __name__ == "__main__":
    unittest.main()
