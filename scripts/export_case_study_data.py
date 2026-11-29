"""Export real Airlytics dbt activity rows for the static case-study page.

Run after the local Spark pipeline has produced Silver sessions and dbt has
materialized main_marts.fact_route_agg. No synthetic fallback is used.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
DATABASE = Path(os.getenv("DUCKDB_PATH", str(ROOT / "warehouse/airlytics.duckdb")))
SCHEMA = os.getenv("DBT_MART_SCHEMA", "main_marts")
OUTPUT = ROOT / "case-study" / "generated" / "activity.json"


def main() -> None:
    if not DATABASE.exists():
        raise SystemExit(
            f"DuckDB database not found: {DATABASE}. Run the local pipeline and dbt build first."
        )
    if not SCHEMA.replace("_", "").isalnum():
        raise SystemExit("DBT_MART_SCHEMA contains unsupported characters.")

    with duckdb.connect(str(DATABASE), read_only=True) as connection:
        table = connection.execute(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema = ? AND table_name = 'fact_route_agg'",
            [SCHEMA],
        ).fetchone()
        if table is None:
            raise SystemExit(
                f"Missing {SCHEMA}.fact_route_agg. Run dbt build after the Spark pipeline."
            )
        rows = connection.execute(
            f'''
            SELECT
                CAST(operating_date AS VARCHAR) AS activity_date,
                SUM(session_count)::BIGINT AS session_count,
                COUNT(DISTINCT callsign)::BIGINT AS distinct_callsigns,
                SUM(observed_ping_count)::BIGINT AS observed_ping_count
            FROM "{SCHEMA}"."fact_route_agg"
            GROUP BY operating_date
            ORDER BY operating_date
            '''
        ).fetchall()

    payload = {
        "source": f"DuckDB / {SCHEMA}.fact_route_agg",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "daily_activity": [
            {
                "activity_date": row[0],
                "session_count": row[1],
                "distinct_callsigns": row[2],
                "observed_ping_count": row[3],
            }
            for row in rows
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(rows)} daily activity rows to {OUTPUT}")
    if not rows:
        print("The mart is currently empty; the case-study chart will show an empty state.")


if __name__ == "__main__":
    main()
