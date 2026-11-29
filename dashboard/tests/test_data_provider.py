"""Regression tests for truthful dashboard data handling."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pandas as pd

from dashboard.data_provider import DashboardDataProvider


def _ping():
    return SimpleNamespace(
        message_id="msg-1",
        icao24="484163",
        callsign="KLM123",
        origin_country="Netherlands",
        latitude=52.30,
        longitude=4.76,
        baro_altitude=2000.0,
        velocity=120.0,
        true_track=180.0,
        vertical_rate=0.0,
        on_ground=False,
        event_timestamp="2026-11-29T10:00:00+00:00",
        event_time_epoch=1795946400,
    )


def test_live_snapshot_maps_canonical_ingestion_schema():
    poll_result = SimpleNamespace(status_code=200, valid_pings=[_ping()])
    with patch("dashboard.data_provider.OpenSkyPoller") as poller_cls:
        poller_cls.return_value.poll_cycle.return_value = poll_result
        frame = DashboardDataProvider().get_live_opensky_pings()

    assert len(frame) == 1
    row = frame.iloc[0]
    assert row["ping_id"] == "msg-1"
    assert row["altitude_baro_m"] == 2000.0
    assert row["velocity_ms"] == 120.0
    assert row["heading_deg"] == 180.0
    assert row["data_source"] == "OpenSky live"


def test_unavailable_live_snapshot_returns_empty_not_synthetic():
    poll_result = SimpleNamespace(status_code=503, valid_pings=[])
    with patch("dashboard.data_provider.OpenSkyPoller") as poller_cls:
        poller_cls.return_value.poll_cycle.return_value = poll_result
        frame = DashboardDataProvider().get_live_opensky_pings()

    assert frame.empty
    assert "data_source" in frame.columns


def test_single_snapshot_does_not_create_flight_legs_or_airport_events():
    provider = DashboardDataProvider()
    pings = pd.DataFrame([{
        "icao24": "484163",
        "on_ground": False,
        "vertical_rate_ms": 4.0,
        "nearest_airport": "EHAM",
        "distance_to_hub_km": 2.0,
    }])

    assert provider.get_curated_flight_legs(pings).empty
    assert provider.get_airport_events(pings).empty
