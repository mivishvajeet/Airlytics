"""Tests for the local DuckDB/dbt project and its Parquet contracts."""

import os
import unittest

try:
    import yaml
    YAML_AVAILABLE = True
except ImportError:
    YAML_AVAILABLE = False

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DBT_DIR = os.path.join(ROOT_DIR, "dbt_airlytics")


class TestDbtProject(unittest.TestCase):
    def test_dbt_project_configuration(self):
        project_file = os.path.join(DBT_DIR, "dbt_project.yml")
        self.assertTrue(os.path.exists(project_file))
        with open(project_file, encoding="utf-8") as stream:
            content = stream.read()
        self.assertIn("name:", content)
        self.assertIn("profile:", content)
        if YAML_AVAILABLE:
            config = yaml.safe_load(content)
            self.assertEqual(config["name"], "airlytics")
            self.assertEqual(config["profile"], "airlytics")

    def test_required_models_exist(self):
        expected = [
            "models/staging/stg_raw_pings.sql",
            "models/staging/stg_airports.sql",
            "models/staging/sources.yml",
            "models/marts/dim_airport.sql",
            "models/marts/fact_flight_leg.sql",
            "models/marts/fact_airport_event.sql",
            "models/marts/fact_route_agg.sql",
            "models/marts/schema.yml",
        ]
        for relative_path in expected:
            self.assertTrue(os.path.exists(os.path.join(DBT_DIR, relative_path)), relative_path)

    def test_active_models_use_duckdb_parquet_not_bigquery(self):
        paths = [
            "models/staging/stg_raw_pings.sql",
            "models/marts/fact_flight_leg.sql",
        ]
        for relative_path in paths:
            with open(os.path.join(DBT_DIR, relative_path), encoding="utf-8") as stream:
                sql = stream.read().upper()
            self.assertIn("READ_PARQUET", sql)
            self.assertNotIn("ST_GEOG", sql)
            self.assertNotIn("INT64", sql)
            self.assertNotIn("FLOAT64", sql)

    def test_dbt_airports_seed_matches_reference_csv(self):
        seed_path = os.path.join(DBT_DIR, "seeds", "airports.csv")
        ref_path = os.path.join(ROOT_DIR, "reference", "airports.csv")
        self.assertTrue(os.path.exists(seed_path))
        with open(seed_path, encoding="utf-8") as s, open(ref_path, encoding="utf-8") as r:
            self.assertEqual(s.read().strip(), r.read().strip())
        with open(os.path.join(DBT_DIR, "models", "staging", "stg_airports.sql"), encoding="utf-8") as stg:
            self.assertIn("ref('airports')", stg.read())

    def test_airport_events_are_not_fabricated(self):
        path = os.path.join(DBT_DIR, "models", "marts", "fact_airport_event.sql")
        with open(path, encoding="utf-8") as stream:
            sql = stream.read().upper()
        self.assertIn("WHERE FALSE", sql)
        self.assertNotIn("ST_CONTAINS", sql)


if __name__ == "__main__":
    unittest.main()
