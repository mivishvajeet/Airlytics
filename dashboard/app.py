"""Airlytics — Stylized Local-First Airspace Telemetry & Analytics Portal."""

from __future__ import annotations

from datetime import datetime, timezone
from html import escape
import json
import math
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

from dashboard.data_provider import (
    DashboardDataProvider,
    PING_COLUMNS,
    REGION_PRESETS,
    compass_direction,
    haversine_km,
    inspect_local_artifacts,
    load_reference_airports,
)
from dashboard.ui import (
    ThemePalette,
    get_theme,
    inject_css,
    render_banner,
    render_empty_state,
    render_footer,
    render_html,
    render_kpi_strip,
    render_pipeline_diagram,
    render_section_header,
    render_topbar,
)

# -----------------------------------------------------------------------------
# 1. Page Configuration & Session Defaults
# -----------------------------------------------------------------------------
LOGO_PATH = ROOT_DIR / "dashboard" / "assets" / "logo.svg"
st.set_page_config(
    page_title="Airlytics — Airspace Telemetry Portal",
    page_icon=str(LOGO_PATH) if LOGO_PATH.exists() else "✈️",
    layout="wide",
    initial_sidebar_state="collapsed",
)

DEFAULTS = {
    "theme": "dark",
    "source_mode": "Live OpenSky Feed",
    "region": "Western Europe",
    "speed_unit": "km/h",
    "alt_unit": "m",
    "daily_chart_type": "Bar",
    "daily_metric": "Sessions",
}
for _key, _val in DEFAULTS.items():
    if _key not in st.session_state:
        st.session_state[_key] = _val

THEME: ThemePalette = get_theme(st.session_state.theme)
inject_css(THEME)

# -----------------------------------------------------------------------------
# 2. Unit Helpers & Map Geometry Builders
# -----------------------------------------------------------------------------
SPEED_FACTORS = {"km/h": 3.6, "kts": 1.94384, "m/s": 1.0}
ALT_FACTORS = {"m": 1.0, "ft": 3.28084}

PHASE_COLORS = {
    "Climbing": "#34d399",
    "Cruising": "#38bdf8",
    "Descending": "#fb7185",
    "On Ground": "#fbbf24",
    "Unknown": "#94a3b8",
}

AVIATION_ALT_SCALE = [
    [0.0, "#f59e0b"],
    [0.25, "#34d399"],
    [0.58, "#38bdf8"],
    [0.82, "#6366f1"],
    [1.0, "#c084fc"],
]


def fmt_speed(mps: Any, unit: str) -> str:
    if mps is None or pd.isna(mps):
        return "—"
    return f"{float(mps) * SPEED_FACTORS[unit]:,.0f} {unit}" if unit != "m/s" else f"{float(mps):.1f} {unit}"


def fmt_alt(meters: Any, unit: str) -> str:
    if meters is None or pd.isna(meters):
        return "—"
    return f"{float(meters) * ALT_FACTORS[unit]:,.0f} {unit}"


def _circle_ring_coords(lat: float, lon: float, radius_km: float, steps: int = 36) -> Tuple[List[float], List[float]]:
    """Build geodesic-approximated ring lat/lon lists for airport proximity halos."""
    lats: List[float] = []
    lons: List[float] = []
    dlat = radius_km / 111.32
    cos_lat = max(0.2, math.cos(math.radians(lat)))
    dlon = radius_km / (111.32 * cos_lat)
    for i in range(steps + 1):
        theta = 2.0 * math.pi * i / steps
        lats.append(lat + dlat * math.sin(theta))
        lons.append(lon + dlon * math.cos(theta))
    return lats, lons


def _heading_vector_segments(df: pd.DataFrame, max_vectors: int = 240) -> Tuple[List[Optional[float]], List[Optional[float]]]:
    """Project short forward heading vector lines scaled by ground speed."""
    lats: List[Optional[float]] = []
    lons: List[Optional[float]] = []
    if df.empty:
        return lats, lons
    airborne = df[
        (~df["on_ground"].astype(bool))
        & df["heading_deg"].notna()
        & df["velocity_ms"].notna()
    ].head(max_vectors)
    for row in airborne.itertuples(index=False):
        speed_km = max(12.0, min(42.0, float(row.velocity_ms) * 0.14))
        rad = math.radians(float(row.heading_deg))
        cos_lat = max(0.2, math.cos(math.radians(float(row.latitude))))
        end_lat = float(row.latitude) + (speed_km * math.cos(rad)) / 111.32
        end_lon = float(row.longitude) + (speed_km * math.sin(rad)) / (111.32 * cos_lat)
        lats.extend([float(row.latitude), end_lat, None])
        lons.extend([float(row.longitude), end_lon, None])
    return lats, lons


def style_plotly_fig(fig: go.Figure, height: int = 320, title: str = "") -> go.Figure:
    fig.update_layout(
        template=THEME.plotly_template,
        height=height,
        title={"text": title, "font": {"size": 14, "family": "Space Grotesk, Inter, sans-serif", "color": THEME.text}} if title else None,
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font={"color": THEME.text_secondary, "family": "Inter, sans-serif", "size": 12},
        margin={"l": 18, "r": 18, "t": 44 if title else 16, "b": 28},
        hoverlabel={
            "bgcolor": THEME.bg_elevated,
            "bordercolor": THEME.border_strong,
            "font": {"color": THEME.text, "family": "JetBrains Mono, monospace", "size": 11},
        },
        legend={"bgcolor": "rgba(0,0,0,0)", "font": {"color": THEME.text_secondary, "size": 11}},
    )
    fig.update_xaxes(gridcolor=THEME.grid_color, zerolinecolor=THEME.grid_color)
    fig.update_yaxes(gridcolor=THEME.grid_color, zerolinecolor=THEME.grid_color)
    return fig


def build_radar_map(
    df: pd.DataFrame,
    region_name: str,
    airports: List[Dict[str, Any]],
    speed_unit: str,
    alt_unit: str,
    color_mode: str,
    show_vectors: bool,
    show_hubs: bool,
    selected_icao: Optional[str] = None,
) -> go.Figure:
    df = df.reset_index(drop=True)
    preset = REGION_PRESETS.get(region_name, REGION_PRESETS["Western Europe"])
    lamin, lomin, lamax, lomax = preset["bbox"]
    fig = go.Figure()

    # 1. Airport 25 km proximity halos + hub diamonds
    region_hubs = [
        ap for ap in airports
        if lamin - 1.5 <= ap["lat"] <= lamax + 1.5 and lomin - 1.5 <= ap["lon"] <= lomax + 1.5
    ]
    if show_hubs and region_hubs:
        ring_lats: List[Optional[float]] = []
        ring_lons: List[Optional[float]] = []
        for hub in region_hubs:
            rlats, rlons = _circle_ring_coords(hub["lat"], hub["lon"], 25.0)
            ring_lats.extend(rlats + [None])
            ring_lons.extend(rlons + [None])
        fig.add_trace(go.Scattermap(
            lat=ring_lats,
            lon=ring_lons,
            mode="lines",
            line={"color": "rgba(56, 189, 248, 0.35)", "width": 1.3},
            hoverinfo="skip",
            name="25 km hub zone",
            showlegend=True,
        ))
        fig.add_trace(go.Scattermap(
            lat=[h["lat"] for h in region_hubs],
            lon=[h["lon"] for h in region_hubs],
            mode="markers+text",
            marker={"size": 9, "color": THEME.text, "symbol": "circle", "opacity": 0.9},
            text=[h["iata"] if h["iata"] != "—" else h["icao"] for h in region_hubs],
            textposition="top center",
            textfont={"size": 10, "color": THEME.accent, "family": "JetBrains Mono, monospace"},
            customdata=[
                [h["icao"], h["name"], h["country"], f'{h["elevation_ft"]:,} ft']
                for h in region_hubs
            ],
            hovertemplate=(
                "<b>%{customdata[0]} — %{customdata[1]}</b><br>"
                "Country: %{customdata[2]}<br>"
                "Elevation: %{customdata[3]}<extra>Reference hub</extra>"
            ),
            name="Reference hubs",
            showlegend=True,
        ))

    # 2. Heading vector lines
    if show_vectors and not df.empty:
        vec_lats, vec_lons = _heading_vector_segments(df)
        if vec_lats:
            fig.add_trace(go.Scattermap(
                lat=vec_lats,
                lon=vec_lons,
                mode="lines",
                line={"color": "rgba(56, 189, 248, 0.45)", "width": 1.5},
                hoverinfo="skip",
                name="Heading vector",
                showlegend=True,
            ))

    # 3. Aircraft markers
    if not df.empty:
        alt_factor = ALT_FACTORS[alt_unit]
        spd_factor = SPEED_FACTORS[speed_unit]
        hover_texts = [
            (
                f"<b>{row.callsign}</b> ({row.icao24})<br>"
                f"Phase: {row.flight_phase}<br>"
                f"Country: {row.origin_country}<br>"
                f"Altitude: {fmt_alt(row.altitude_baro_m, alt_unit)}<br>"
                f"Speed: {fmt_speed(row.velocity_ms, speed_unit)}<br>"
                f"Heading: {f'{row.heading_deg:.0f}° ({compass_direction(row.heading_deg)})' if pd.notna(row.heading_deg) else '—'}<br>"
                f"V-Rate: {f'{row.vertical_rate_ms:+.1f} m/s' if pd.notna(row.vertical_rate_ms) else '—'}<br>"
                f"Squawk: {row.squawk} · Source: {row.position_source_label}<br>"
                f"Nearest: {row.nearest_airport_name}"
                + (f" ({row.distance_to_hub_km:.1f} km)" if pd.notna(row.distance_to_hub_km) else "")
            )
            for row in df.itertuples(index=False)
        ]

        if color_mode == "Flight phase":
            for phase, color in PHASE_COLORS.items():
                sub = df[df["flight_phase"] == phase]
                if sub.empty:
                    continue
                sub_hover = [hover_texts[i] for i in sub.index] if set(sub.index).issubset(set(range(len(hover_texts)))) else [
                    f"<b>{r.callsign}</b> ({r.icao24}) · {phase}" for r in sub.itertuples(index=False)
                ]
                fig.add_trace(go.Scattermap(
                    lat=sub["latitude"],
                    lon=sub["longitude"],
                    mode="markers",
                    marker={"size": 10 if phase != "On Ground" else 8, "color": color, "opacity": 0.92},
                    text=sub_hover,
                    hovertemplate="%{text}<extra></extra>",
                    name=f"{phase} ({len(sub)})",
                ))
        else:
            alt_vals = df["altitude_baro_m"].fillna(0.0).astype(float) * alt_factor
            fig.add_trace(go.Scattermap(
                lat=df["latitude"],
                lon=df["longitude"],
                mode="markers",
                marker={
                    "size": 10,
                    "opacity": 0.92,
                    "color": alt_vals,
                    "colorscale": AVIATION_ALT_SCALE,
                    "cmin": 0,
                    "cmax": 12500 * alt_factor,
                    "showscale": True,
                    "colorbar": {
                        "title": {"text": f"Alt ({alt_unit})", "font": {"color": THEME.text_secondary, "size": 11}},
                        "tickfont": {"color": THEME.text_secondary, "size": 10},
                        "thickness": 12,
                        "len": 0.72,
                        "bgcolor": "rgba(11,18,34,0.65)" if THEME.mode == "dark" else "rgba(255,255,255,0.75)",
                        "outlinewidth": 0,
                    },
                },
                text=hover_texts,
                hovertemplate="%{text}<extra></extra>",
                name=f"Aircraft ({len(df)})",
                showlegend=False,
            ))

        # 4. Highlight selected aircraft
        if selected_icao:
            sel = df[df["icao24"] == selected_icao]
            if not sel.empty:
                row = sel.iloc[0]
                fig.add_trace(go.Scattermap(
                    lat=[row["latitude"]],
                    lon=[row["longitude"]],
                    mode="markers",
                    marker={"size": 22, "color": "rgba(56, 189, 248, 0.25)"},
                    hoverinfo="skip",
                    name="Selected",
                ))
                fig.add_trace(go.Scattermap(
                    lat=[row["latitude"]],
                    lon=[row["longitude"]],
                    mode="markers+text",
                    marker={"size": 11, "color": "#ffffff"},
                    text=[row["callsign"]],
                    textposition="bottom center",
                    textfont={"size": 11, "color": "#38bdf8", "family": "JetBrains Mono, monospace"},
                    hoverinfo="skip",
                    showlegend=False,
                ))

    fig.update_layout(
        map={
            "style": THEME.map_style,
            "center": preset["center"],
            "zoom": preset["zoom"],
        },
        height=560,
        margin={"r": 0, "t": 0, "l": 0, "b": 0},
        paper_bgcolor="rgba(0,0,0,0)",
        legend={
            "x": 0.015,
            "y": 0.98,
            "bgcolor": "rgba(10, 16, 30, 0.78)" if THEME.mode == "dark" else "rgba(255, 255, 255, 0.86)",
            "bordercolor": THEME.border,
            "borderwidth": 1,
            "font": {"color": THEME.text, "size": 11},
        },
        hoverlabel={
            "bgcolor": THEME.bg_elevated,
            "bordercolor": THEME.accent,
            "font": {"color": THEME.text, "family": "JetBrains Mono, monospace", "size": 11},
        },
    )
    return fig


def build_global_hub_map(airports: List[Dict[str, Any]], counts_map: Dict[str, int]) -> go.Figure:
    fig = go.Figure()
    lats = [ap["lat"] for ap in airports]
    lons = [ap["lon"] for ap in airports]
    sizes = [12 + min(22, counts_map.get(ap["icao"], 0) * 1.8) for ap in airports]
    colors = [THEME.emerald if counts_map.get(ap["icao"], 0) > 0 else THEME.accent for ap in airports]
    labels = [ap["iata"] if ap["iata"] != "—" else ap["icao"] for ap in airports]
    hover = [
        (
            f"<b>{ap['icao']} / {ap['iata']} — {ap['name']}</b><br>"
            f"{ap['municipality']}, {ap['country']} ({ap['continent']})<br>"
            f"Elevation: {ap['elevation_ft']:,} ft<br>"
            f"Nearby (≤100 km in snapshot): {counts_map.get(ap['icao'], 0)}"
        )
        for ap in airports
    ]
    fig.add_trace(go.Scattermap(
        lat=lats,
        lon=lons,
        mode="markers+text",
        marker={"size": sizes, "color": colors, "opacity": 0.9},
        text=labels,
        textposition="top center",
        textfont={"size": 10, "color": THEME.text, "family": "JetBrains Mono, monospace"},
        hovertext=hover,
        hovertemplate="%{hovertext}<extra></extra>",
        showlegend=False,
    ))
    fig.update_layout(
        map={"style": THEME.map_style, "center": {"lat": 32.0, "lon": 14.0}, "zoom": 1.35},
        height=430,
        margin={"r": 0, "t": 0, "l": 0, "b": 0},
        paper_bgcolor="rgba(0,0,0,0)",
        hoverlabel={
            "bgcolor": THEME.bg_elevated,
            "bordercolor": THEME.accent,
            "font": {"color": THEME.text, "family": "JetBrains Mono, monospace", "size": 11},
        },
    )
    return fig


# -----------------------------------------------------------------------------
# 3. Cached Data Loaders
# -----------------------------------------------------------------------------
@st.cache_data(ttl=15.0, show_spinner="Polling OpenSky Network…")
def fetch_live_snapshot(region_name: str) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    return DashboardDataProvider().get_live_opensky_snapshot(region_name=region_name)


@st.cache_data(ttl=120.0, show_spinner=False)
def fetch_demo_bundle(region_name: str) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    provider = DashboardDataProvider()
    pings = provider.get_synthetic_pings(count=150, region_name=region_name)
    sessions = provider.get_demo_curated_sessions()
    activity = provider.get_demo_daily_activity(sessions)
    return pings, sessions, activity


provider = DashboardDataProvider()
airports = load_reference_airports()

# -----------------------------------------------------------------------------
# 4. Control Bar (clean, compact, real controls — zero dead state)
# -----------------------------------------------------------------------------
ctrl1, ctrl2, ctrl3, ctrl4, ctrl5, ctrl6 = st.columns([1.8, 1.5, 0.85, 0.8, 0.72, 0.95])
with ctrl1:
    source_mode = st.selectbox(
        "Data Mode",
        ["Live OpenSky Feed", "Demo Mode (Simulated)", "Local Warehouse (DuckDB)"],
        index=["Live OpenSky Feed", "Demo Mode (Simulated)", "Local Warehouse (DuckDB)"].index(
            st.session_state.source_mode
        ),
        label_visibility="collapsed",
    )
    if source_mode != st.session_state.source_mode:
        st.session_state.source_mode = source_mode
        st.rerun()

with ctrl2:
    region = st.selectbox(
        "Airspace Region",
        list(REGION_PRESETS.keys()),
        index=list(REGION_PRESETS.keys()).index(st.session_state.region),
        label_visibility="collapsed",
    )
    if region != st.session_state.region:
        st.session_state.region = region
        st.rerun()

with ctrl3:
    speed_unit = st.selectbox(
        "Speed Unit",
        ["km/h", "kts", "m/s"],
        index=["km/h", "kts", "m/s"].index(st.session_state.speed_unit),
        label_visibility="collapsed",
    )
    st.session_state.speed_unit = speed_unit

with ctrl4:
    alt_unit = st.selectbox(
        "Altitude Unit",
        ["m", "ft"],
        index=["m", "ft"].index(st.session_state.alt_unit),
        label_visibility="collapsed",
    )
    st.session_state.alt_unit = alt_unit

with ctrl5:
    theme_btn = "☀️ Light" if THEME.mode == "dark" else "🌙 Dark"
    if st.button(theme_btn, width="stretch"):
        st.session_state.theme = "light" if THEME.mode == "dark" else "dark"
        st.rerun()

with ctrl6:
    if st.button("↻ Refresh", width="stretch"):
        fetch_live_snapshot.clear()
        st.rerun()

# -----------------------------------------------------------------------------
# 5. Load Active Datasets Honestly (no silent fallbacks!)
# -----------------------------------------------------------------------------
poll_meta: Dict[str, Any] = {}
is_demo = st.session_state.source_mode == "Demo Mode (Simulated)"
is_warehouse_only = st.session_state.source_mode == "Local Warehouse (DuckDB)"

if is_demo:
    pings_df, sessions_df, activity_df = fetch_demo_bundle(st.session_state.region)
    status_kind = "demo"
    status_text = "DEMO MODE"
    source_label = "SIMULATED DATA"
    capture_label = f'SNAPSHOT {datetime.now(timezone.utc).strftime("%H:%M:%S")} UTC'
elif is_warehouse_only:
    pings_df = provider._empty(PING_COLUMNS)
    sessions_df = provider.get_curated_flight_legs()
    activity_df = provider.get_route_aggregates()
    status_kind = "live" if not sessions_df.empty else "info"
    status_text = "WAREHOUSE READY" if not sessions_df.empty else "WAREHOUSE EMPTY"
    source_label = "DUCKDB / DBT"
    capture_label = f'{len(sessions_df)} CLOSED SESSIONS'
else:
    pings_df, poll_meta = fetch_live_snapshot(st.session_state.region)
    sessions_df = provider.get_curated_flight_legs()
    activity_df = provider.get_route_aggregates()
    if poll_meta.get("status_code") == 200 and not pings_df.empty:
        status_kind = "live"
        status_text = "LIVE OPENSKY"
        capture_ts = str(poll_meta.get("captured_at_utc", ""))[11:19]
        capture_label = f'{capture_ts} UTC · {int(poll_meta.get("api_latency_ms", 0))} ms'
    else:
        status_kind = "offline"
        status_text = f'HTTP {poll_meta.get("status_code", "ERR")}'
        capture_label = "NO LIVE DATA"
    source_label = "OPENSKY REST"

render_topbar(
    source_label=source_label,
    status_kind=status_kind,
    status_text=status_text,
    capture_label=capture_label,
    region_label=st.session_state.region,
)

if is_demo:
    render_banner(
        "demo",
        "Demo Mode active —",
        "Simulated airspace positions, closed sessions, and daily aggregates are displayed with physics-coherent values so you can preview every view. Nothing here is a live OpenSky feed or measured DuckDB output.",
        badge="SIMULATED",
    )
elif status_kind == "offline":
    render_banner(
        "offline",
        "OpenSky live snapshot unavailable —",
        f'Received HTTP {poll_meta.get("status_code")} for {st.session_state.region}. No synthetic records are substituted automatically. Switch to Demo Mode in the top bar to preview populated visuals.',
        badge="NO FALLBACK",
    )

# -----------------------------------------------------------------------------
# 6. Navigation Tabs
# -----------------------------------------------------------------------------
tab_radar, tab_sessions, tab_hubs, tab_why, tab_quality = st.tabs([
    "Live Radar",
    "Sessions & Activity",
    "Airport Hubs",
    "Why Airlytics",
    "Data Quality & Schema",
])

# =============================================================================
# TAB 1: LIVE RADAR
# =============================================================================
with tab_radar:
    total_ac = len(pings_df)
    if not pings_df.empty:
        airborne_mask = ~pings_df["on_ground"].astype(bool)
        airborne_n = int(airborne_mask.sum())
        ground_n = int((~airborne_mask).sum())
        airborne_pct = f"{(airborne_n / total_ac * 100):.0f}% of snapshot"
        spd_mean = pings_df.loc[airborne_mask, "velocity_ms"].mean()
        alt_max = pings_df["altitude_baro_m"].max()
        climb_n = int((pings_df["flight_phase"] == "Climbing").sum())
        cruise_n = int((pings_df["flight_phase"] == "Cruising").sum())
        desc_n = int((pings_df["flight_phase"] == "Descending").sum())
        countries_n = int(pings_df["origin_country"].nunique())
        near_hub_n = int((pings_df["nearest_airport"] != "EN-ROUTE").sum())
        speed_val = f"{spd_mean * SPEED_FACTORS[speed_unit]:,.0f}" if pd.notna(spd_mean) and speed_unit != "m/s" else (f"{spd_mean:.1f}" if pd.notna(spd_mean) else "—")
        max_alt_sub = f"Max alt: {fmt_alt(alt_max, alt_unit)}"
    else:
        airborne_n = ground_n = climb_n = cruise_n = desc_n = countries_n = near_hub_n = 0
        airborne_pct = "No snapshot loaded"
        speed_val = "—"
        max_alt_sub = "—"

    render_kpi_strip([
        {
            "label": "Airborne Aircraft",
            "value": f"{airborne_n:,}",
            "sub": airborne_pct,
            "tone": THEME.accent,
        },
        {
            "label": "On Ground / Taxiing",
            "value": f"{ground_n:,}",
            "sub": f"{near_hub_n:,} within 25 km of a hub",
            "tone": THEME.amber,
        },
        {
            "label": "Avg Airborne Speed",
            "value": speed_val,
            "unit": speed_unit if speed_val != "—" else "",
            "sub": max_alt_sub,
            "tone": THEME.accent_alt,
        },
        {
            "label": "Flight Phases",
            "value": f"{climb_n} / {cruise_n} / {desc_n}",
            "sub": "Climb · Cruise · Descend",
            "tone": THEME.emerald,
        },
        {
            "label": "Origin Countries",
            "value": f"{countries_n:,}",
            "sub": (
                f'{len(sessions_df):,} demo sessions' if is_demo
                else f'{len(sessions_df):,} DuckDB sessions'
            ),
            "tone": THEME.rose,
        },
    ])

    if is_warehouse_only:
        render_empty_state(
            "Warehouse-only mode selected",
            "Switch to Live OpenSky Feed or Demo Mode (Simulated) in the top bar to view real-time or simulated airspace maps, or open Sessions & Activity to inspect DuckDB marts.",
        )
    else:
        # Filter bar
        f1, f2, f3, f4, f5 = st.columns([1.6, 1.35, 1.35, 1.1, 1.1])
        with f1:
            search_q = st.text_input(
                "Search", placeholder="Callsign, ICAO24, or squawk…", label_visibility="collapsed"
            )
        with f2:
            phase_opts = ["All phases", "Climbing", "Cruising", "Descending", "On Ground", "Unknown"]
            phase_sel = st.selectbox("Phase", phase_opts, label_visibility="collapsed")
        with f3:
            country_list = ["All countries"] + (
                sorted(pings_df["origin_country"].dropna().unique().tolist()) if not pings_df.empty else []
            )
            country_sel = st.selectbox("Country", country_list, label_visibility="collapsed")
        with f4:
            color_mode = st.selectbox("Color by", ["Altitude", "Flight phase"], label_visibility="collapsed")
        with f5:
            min_alt_max = 12000 if alt_unit == "m" else 40000
            min_alt_step = 500 if alt_unit == "m" else 2000
            min_alt_ui = st.slider(f"Min alt ({alt_unit})", 0, min_alt_max, 0, step=min_alt_step)
        min_alt_m = min_alt_ui / ALT_FACTORS[alt_unit]

        t1, t2, t3, t4 = st.columns([1.2, 1.2, 1.2, 2.4])
        with t1:
            only_airborne = st.checkbox("Airborne only", value=False)
        with t2:
            show_vectors = st.checkbox("Heading vectors", value=True)
        with t3:
            show_hubs = st.checkbox("Hub 25 km zones", value=True)
        with t4:
            selected_label = None
            selected_icao = None
            if not pings_df.empty:
                choices = ["None"] + [
                    f"{r.callsign} ({r.icao24})" for r in pings_df.sort_values("callsign").head(180).itertuples(index=False)
                ]
                pick = st.selectbox("Inspect aircraft", choices, label_visibility="collapsed")
                if pick != "None":
                    selected_label = pick
                    selected_icao = pick.split("(")[-1].rstrip(")")

        filtered = pings_df.copy()
        if not filtered.empty:
            if only_airborne:
                filtered = filtered[~filtered["on_ground"].astype(bool)]
            if phase_sel != "All phases":
                filtered = filtered[filtered["flight_phase"] == phase_sel]
            if country_sel != "All countries":
                filtered = filtered[filtered["origin_country"] == country_sel]
            if min_alt_m > 0:
                filtered = filtered[filtered["altitude_baro_m"].fillna(-1.0) >= min_alt_m]
            if search_q.strip():
                q = search_q.strip().upper()
                filtered = filtered[
                    filtered["callsign"].str.upper().str.contains(q, na=False)
                    | filtered["icao24"].str.upper().str.contains(q, na=False)
                    | filtered["squawk"].astype(str).str.upper().str.contains(q, na=False)
                ]
        filtered = filtered.reset_index(drop=True)

        map_col, side_col = st.columns([2.75, 1.15])
        with map_col:
            render_section_header(
                f"Airspace radar — {st.session_state.region}",
                f"{len(filtered):,} matched · {source_label}",
            )
            radar_fig = build_radar_map(
                df=filtered,
                region_name=st.session_state.region,
                airports=airports,
                speed_unit=speed_unit,
                alt_unit=alt_unit,
                color_mode=color_mode,
                show_vectors=show_vectors,
                show_hubs=show_hubs,
                selected_icao=selected_icao,
            )
            st.plotly_chart(radar_fig, width="stretch")

        with side_col:
            render_section_header("Live telemetry profile", "ALTITUDE & PHASE")
            if not filtered.empty:
                phase_counts = (
                    filtered["flight_phase"]
                    .value_counts()
                    .reindex(["Climbing", "Cruising", "Descending", "On Ground", "Unknown"], fill_value=0)
                    .reset_index()
                )
                phase_counts.columns = ["Phase", "Count"]
                phase_counts = phase_counts[phase_counts["Count"] > 0]
                fig_phase = px.bar(
                    phase_counts,
                    x="Count",
                    y="Phase",
                    orientation="h",
                    color="Phase",
                    color_discrete_map=PHASE_COLORS,
                )
                fig_phase.update_layout(showlegend=False)
                style_plotly_fig(fig_phase, height=235, title="Flight phase mix")
                st.plotly_chart(fig_phase, width="stretch")

                alt_plot = filtered[filtered["altitude_baro_m"].notna()].copy()
                if not alt_plot.empty:
                    alt_plot["display_alt"] = alt_plot["altitude_baro_m"] * ALT_FACTORS[alt_unit]
                    fig_alt = px.histogram(
                        alt_plot,
                        x="display_alt",
                        nbins=14,
                        color_discrete_sequence=[THEME.accent],
                        labels={"display_alt": f"Altitude ({alt_unit})"},
                    )
                    fig_alt.update_traces(marker_line_width=0.6, marker_line_color=THEME.bg)
                    style_plotly_fig(fig_alt, height=235, title=f"Altitude distribution ({alt_unit})")
                    st.plotly_chart(fig_alt, width="stretch")
                else:
                    render_empty_state("No altitude values", "Matched pings do not include barometric altitude.")
            else:
                render_empty_state("No aircraft match", "Broaden filters or switch to Demo Mode to inspect the radar.")

        # Full single-aircraft telemetry inspector
        if selected_icao and not pings_df.empty:
            match_rows = pings_df[pings_df["icao24"] == selected_icao]
            if not match_rows.empty:
                ac = match_rows.iloc[0]
                phase_color = PHASE_COLORS.get(ac["flight_phase"], THEME.accent)
                specs = [
                    ("Baro Altitude", fmt_alt(ac["altitude_baro_m"], alt_unit)),
                    ("Geo Altitude", fmt_alt(ac["geo_altitude_m"], alt_unit)),
                    ("Ground Speed", fmt_speed(ac["velocity_ms"], speed_unit)),
                    ("Heading", f"{ac['heading_deg']:.0f}° ({compass_direction(ac['heading_deg'])})" if pd.notna(ac["heading_deg"]) else "—"),
                    ("Vertical Rate", f"{ac['vertical_rate_ms']:+.1f} m/s" if pd.notna(ac["vertical_rate_ms"]) else "—"),
                    ("Squawk / SPI", f"{ac['squawk']} · {'SPI' if ac['spi'] else 'normal'}"),
                    ("Position Source", f"{ac['position_source_label']} (code {ac['position_source']})"),
                    ("Coordinates", f"{ac['latitude']:.4f}, {ac['longitude']:.4f}"),
                    ("Nearest Hub", f"{ac['nearest_airport']} ({ac['distance_to_hub_km']:.1f} km)" if pd.notna(ac["distance_to_hub_km"]) else "En-route (>25 km)"),
                    ("Event Time UTC", str(ac["event_timestamp"])[:19].replace("T", " ")),
                    ("Ingest Time UTC", str(ac["ingest_timestamp"])[:19].replace("T", " ")),
                    ("Ping ID", str(ac["ping_id"])[:18]),
                ]
                spec_html = "".join(
                    f'<div class="al-spec"><div class="al-spec-k">{escape(k)}</div>'
                    f'<div class="al-spec-v">{escape(v)}</div></div>'
                    for k, v in specs
                )
                render_html(
                    f'<div class="al-inspector">'
                    f'<div class="al-inspector-head">'
                    f'<div><span class="al-callsign">{escape(str(ac["callsign"]))}</span>'
                    f'<span class="al-icao">{escape(str(ac["icao24"]).upper())}</span></div>'
                    f'<span class="al-pill" style="color:{phase_color};border-color:{phase_color}55;background:{phase_color}1f">'
                    f'{escape(str(ac["flight_phase"]))} · {escape(str(ac["origin_country"]))}</span>'
                    f'</div>'
                    f'<div class="al-spec-grid">{spec_html}</div>'
                    f'</div>'
                )

        # Formatted telemetry table
        render_section_header(
            f"Telemetry snapshot table ({len(filtered):,} matched)",
            "ALL CANONICAL FIELDS",
        )
        if not filtered.empty:
            tbl = filtered.copy()
            tbl["display_alt"] = (tbl["altitude_baro_m"] * ALT_FACTORS[alt_unit]).round(0)
            tbl["display_speed"] = (tbl["velocity_ms"] * SPEED_FACTORS[speed_unit]).round(1)
            tbl["heading_dir"] = tbl["heading_deg"].apply(
                lambda d: f"{d:.0f}° {compass_direction(d)}" if pd.notna(d) else "—"
            )
            tbl["event_utc"] = pd.to_datetime(tbl["event_timestamp"], utc=True).dt.strftime("%H:%M:%S")
            display_cols = [
                "callsign", "icao24", "flight_phase", "origin_country",
                "display_alt", "display_speed", "heading_dir", "vertical_rate_ms",
                "squawk", "position_source_label", "nearest_airport_name",
                "distance_to_hub_km", "event_utc",
            ]
            st.dataframe(
                tbl[display_cols].head(120),
                width="stretch",
                hide_index=True,
                column_config={
                    "callsign": st.column_config.TextColumn("Callsign", width="small"),
                    "icao24": st.column_config.TextColumn("ICAO24", width="small"),
                    "flight_phase": st.column_config.TextColumn("Phase", width="small"),
                    "origin_country": st.column_config.TextColumn("Country", width="medium"),
                    "display_alt": st.column_config.ProgressColumn(
                        f"Altitude ({alt_unit})",
                        format=f"%.0f {alt_unit}",
                        min_value=0,
                        max_value=13000 * ALT_FACTORS[alt_unit],
                    ),
                    "display_speed": st.column_config.NumberColumn(
                        f"Speed ({speed_unit})",
                        format=f"%.1f",
                    ),
                    "heading_dir": st.column_config.TextColumn("Heading", width="small"),
                    "vertical_rate_ms": st.column_config.NumberColumn("V-Rate (m/s)", format="%+.1f"),
                    "squawk": st.column_config.TextColumn("Squawk", width="small"),
                    "position_source_label": st.column_config.TextColumn("Source", width="small"),
                    "nearest_airport_name": st.column_config.TextColumn("Nearest Hub", width="medium"),
                    "distance_to_hub_km": st.column_config.NumberColumn("Hub Dist (km)", format="%.1f"),
                    "event_utc": st.column_config.TextColumn("Event UTC", width="small"),
                },
            )
        else:
            render_empty_state(
                "No telemetry rows available",
                "Refresh OpenSky or switch to Demo Mode (Simulated) to inspect formatted flight telemetry rows.",
            )

# =============================================================================
# TAB 2: SESSIONS & ACTIVITY
# =============================================================================
with tab_sessions:
    if is_demo:
        render_banner(
            "demo",
            "Demo curated layer —",
            "Daily metrics below are computed directly from the 45 demo closed sessions so every KPI, ping ratio, and chart agrees mathematically. Switch to Live/Warehouse mode to read real DuckDB/dbt marts.",
            badge="DEMO MART",
        )
    else:
        render_banner(
            "info",
            "Warehouse-backed layer —",
            "These views read Spark-sessionized, watermark-closed sessions (`fact_flight_leg`) and daily summaries (`fact_route_agg`) from DuckDB/dbt. They are separate from the single-point OpenSky radar snapshot.",
            badge="DUCKDB / DBT",
        )

    if sessions_df.empty and activity_df.empty:
        render_empty_state(
            "No curated sessions in DuckDB yet",
            "Start Kafka and PySpark, wait for the 15-minute inactivity gap + 10-minute watermark to close sessions, then build dbt marts. To preview this UI now, pick Demo Mode (Simulated) in the top bar.",
            command="make up && make dbt && python scripts/export_case_study_data.py",
        )
    else:
        # Compute 100% consistent KPIs straight from the active DataFrames
        n_sessions = len(sessions_df)
        n_callsigns = int(sessions_df["callsign"].nunique()) if not sessions_df.empty else 0
        total_pings = int(sessions_df["pings_count"].sum()) if not sessions_df.empty else (
            int(activity_df["observed_ping_count"].sum()) if not activity_df.empty else 0
        )
        avg_pings = (total_pings / n_sessions) if n_sessions else 0.0
        avg_dur = float(sessions_df["duration_minutes"].mean()) if not sessions_df.empty else 0.0
        avg_spd = float(sessions_df["avg_velocity_ms"].mean()) if not sessions_df.empty else 0.0
        n_days = int(pd.to_datetime(activity_df["operating_date"]).dt.date.nunique()) if not activity_df.empty else 0

        render_kpi_strip([
            {"label": "Closed Sessions", "value": f"{n_sessions:,}", "sub": f"Across {n_days} operating day(s)", "tone": THEME.accent},
            {"label": "Distinct Callsigns", "value": f"{n_callsigns:,}", "sub": "Unique observed callsigns", "tone": THEME.accent_alt},
            {"label": "Observed Pings", "value": f"{total_pings:,}", "sub": f"Avg {avg_pings:.1f} pings / session", "tone": THEME.emerald},
            {"label": "Avg Session Duration", "value": f"{avg_dur:.1f}", "unit": "min", "sub": "15m inactivity gap", "tone": THEME.amber},
            {"label": "Avg Session Speed", "value": f"{avg_spd * SPEED_FACTORS[speed_unit]:,.0f}" if speed_unit != "m/s" else f"{avg_spd:.1f}", "unit": speed_unit, "sub": "Mean across closed legs", "tone": THEME.rose},
        ])

        # Interactive Daily Trend controls
        dc1, dc2, dc3 = st.columns([2.8, 1.1, 1.1])
        with dc1:
            render_section_header("Daily aircraft activity trend", "FACT_ROUTE_AGG · NOT AIRPORT ROUTES")
        with dc2:
            metric_choice = st.selectbox(
                "Daily metric",
                ["Sessions", "Observed Pings", "Distinct Callsigns"],
                index=["Sessions", "Observed Pings", "Distinct Callsigns"].index(st.session_state.daily_metric),
                label_visibility="collapsed",
            )
            st.session_state.daily_metric = metric_choice
        with dc3:
            chart_type = st.selectbox(
                "Chart style",
                ["Bar", "Line"],
                index=["Bar", "Line"].index(st.session_state.daily_chart_type),
                label_visibility="collapsed",
            )
            st.session_state.daily_chart_type = chart_type

        if not activity_df.empty:
            daily = activity_df.copy()
            daily["operating_date"] = pd.to_datetime(daily["operating_date"]).dt.strftime("%Y-%m-%d")
            daily_grp = daily.groupby("operating_date", as_index=False).agg(
                Sessions=("session_count", "sum"),
                Observed_Pings=("observed_ping_count", "sum"),
                Distinct_Callsigns=("callsign", "nunique"),
            ).sort_values("operating_date")
            metric_col = {
                "Sessions": "Sessions",
                "Observed Pings": "Observed_Pings",
                "Distinct Callsigns": "Distinct_Callsigns",
            }[metric_choice]

            if chart_type == "Bar":
                fig_daily = px.bar(
                    daily_grp,
                    x="operating_date",
                    y=metric_col,
                    text=metric_col,
                    color_discrete_sequence=[THEME.accent],
                    labels={"operating_date": "Operating Date", metric_col: metric_choice},
                )
                fig_daily.update_traces(textposition="outside", marker_line_width=0)
            else:
                fig_daily = px.line(
                    daily_grp,
                    x="operating_date",
                    y=metric_col,
                    markers=True,
                    color_discrete_sequence=[THEME.emerald],
                    labels={"operating_date": "Operating Date", metric_col: metric_choice},
                )
                fig_daily.update_traces(line={"width": 3}, marker={"size": 8})
            style_plotly_fig(fig_daily, height=310, title=f"Daily {metric_choice}")
            st.plotly_chart(fig_daily, width="stretch")

        c_left, c_mid, c_right = st.columns(3)
        with c_left:
            if not sessions_df.empty:
                fig_hist = px.histogram(
                    sessions_df,
                    x="duration_minutes",
                    nbins=14,
                    color_discrete_sequence=[THEME.accent_alt],
                    labels={"duration_minutes": "Duration (min)"},
                )
                style_plotly_fig(fig_hist, height=280, title="Session duration distribution")
                st.plotly_chart(fig_hist, width="stretch")
        with c_mid:
            if not sessions_df.empty:
                sc = sessions_df.copy()
                sc["alt_disp"] = sc["max_altitude_m"] * ALT_FACTORS[alt_unit]
                fig_sc = px.scatter(
                    sc,
                    x="duration_minutes",
                    y="alt_disp",
                    size="pings_count",
                    color="origin_country",
                    hover_name="callsign",
                    labels={"duration_minutes": "Duration (min)", "alt_disp": f"Max Alt ({alt_unit})"},
                )
                style_plotly_fig(fig_sc, height=280, title="Max altitude vs duration")
                st.plotly_chart(fig_sc, width="stretch")
        with c_right:
            if not activity_df.empty:
                top_cs = (
                    activity_df.groupby("callsign", as_index=False)["session_count"]
                    .sum()
                    .sort_values("session_count", ascending=False)
                    .head(8)
                )
                fig_cs = px.bar(
                    top_cs,
                    x="callsign",
                    y="session_count",
                    color_discrete_sequence=[THEME.emerald],
                    labels={"callsign": "Callsign", "session_count": "Sessions"},
                )
                style_plotly_fig(fig_cs, height=280, title="Most observed callsigns")
                st.plotly_chart(fig_cs, width="stretch")

        if not sessions_df.empty:
            render_section_header("Closed aircraft sessions", "FACT_FLIGHT_LEG · WATERMARK-CLOSED")
            s_tbl = sessions_df.copy()
            s_tbl["start_utc"] = pd.to_datetime(s_tbl["session_start"], utc=True).dt.strftime("%Y-%m-%d %H:%M")
            s_tbl["end_utc"] = pd.to_datetime(s_tbl["session_end"], utc=True).dt.strftime("%Y-%m-%d %H:%M")
            s_tbl["max_alt_disp"] = (s_tbl["max_altitude_m"] * ALT_FACTORS[alt_unit]).round(0)
            s_tbl["spd_disp"] = (s_tbl["avg_velocity_ms"] * SPEED_FACTORS[speed_unit]).round(1)
            st.dataframe(
                s_tbl[[
                    "flight_leg_id", "callsign", "icao24", "origin_country",
                    "start_utc", "end_utc", "duration_minutes", "pings_count",
                    "max_alt_disp", "spd_disp", "status",
                ]],
                width="stretch",
                hide_index=True,
                column_config={
                    "flight_leg_id": st.column_config.TextColumn("Session ID"),
                    "callsign": st.column_config.TextColumn("Callsign", width="small"),
                    "icao24": st.column_config.TextColumn("ICAO24", width="small"),
                    "origin_country": st.column_config.TextColumn("Country"),
                    "start_utc": st.column_config.TextColumn("Start UTC"),
                    "end_utc": st.column_config.TextColumn("End UTC"),
                    "duration_minutes": st.column_config.NumberColumn("Duration (min)", format="%.1f"),
                    "pings_count": st.column_config.NumberColumn("Pings", format="%d"),
                    "max_alt_disp": st.column_config.NumberColumn(f"Max Alt ({alt_unit})", format="%.0f"),
                    "spd_disp": st.column_config.NumberColumn(f"Avg Speed ({speed_unit})", format="%.1f"),
                    "status": st.column_config.TextColumn("Status", width="small"),
                },
            )

# =============================================================================
# TAB 3: AIRPORT HUBS
# =============================================================================
with tab_hubs:
    render_banner(
        "info",
        "Reference geometry only —",
        "Airports below come from reference/airports.csv (15 global hubs). Nearby counts reflect Euclidean/haversine proximity in the active snapshot — Airlytics does NOT infer takeoffs, landings, or airport congestion from single ADS-B pings.",
        badge="NO FAKE EVENTS",
    )

    counts_25: Dict[str, int] = {}
    counts_100: Dict[str, int] = {}
    for ap in airports:
        c25 = c100 = 0
        if not pings_df.empty:
            for row in pings_df.itertuples(index=False):
                d = haversine_km(float(row.latitude), float(row.longitude), ap["lat"], ap["lon"])
                if d <= 25.0:
                    c25 += 1
                if d <= 100.0:
                    c100 += 1
        counts_25[ap["icao"]] = c25
        counts_100[ap["icao"]] = c100

    render_section_header("Global reference airport network", f"{len(airports)} AIRPORTS · REFERENCE/AIRPORTS.CSV")
    st.plotly_chart(build_global_hub_map(airports, counts_100), width="stretch")

    hub_rows = [
        {
            "ICAO": ap["icao"],
            "IATA": ap["iata"],
            "Airport": ap["name"],
            "City": ap["municipality"],
            "Country": ap["country"],
            "Continent": ap["continent"],
            "Elevation (ft)": ap["elevation_ft"],
            "Core EU Hub": "Yes" if ap["is_core_hub"] else "No",
            "Pings ≤ 25 km": counts_25[ap["icao"]],
            "Pings ≤ 100 km": counts_100[ap["icao"]],
        }
        for ap in airports
    ]
    st.dataframe(
        pd.DataFrame(hub_rows),
        width="stretch",
        hide_index=True,
        column_config={
            "Elevation (ft)": st.column_config.NumberColumn(format="%d ft"),
            "Pings ≤ 25 km": st.column_config.NumberColumn(format="%d"),
            "Pings ≤ 100 km": st.column_config.NumberColumn(format="%d"),
        },
    )

# =============================================================================
# TAB 4: WHY AIRLYTICS & ARCHITECTURE
# =============================================================================
with tab_why:
    render_html(
        '<section class="al-hero">'
        '<div class="al-hero-kicker">Why we are building Airlytics</div>'
        '<h2>Raw flight pings are not the whole story.</h2>'
        '<p>Public ADS-B APIs like OpenSky emit point-in-time position snapshots — not clean sessions, not data quality reports, and not historical analytics. Airlytics is a $0, local-first data engineering platform built to solve the messy reality between a raw aircraft ping and a trustworthy analytical answer: missing frames, late arrivals, invalid coordinates, event-time sessionization, and honest limitations.</p>'
        '</section>'
    )

    render_section_header("Four core problems this system solves", "PROBLEM → ENGINEERING SOLUTION")
    render_html(
        '<div class="al-grid-2">'
        '<div class="al-card"><h4>01 · Isolated updates, no activity context</h4><p>Each API poll only tells you where an aircraft stood at one second. Airlytics buffers pings in Kafka and groups them in PySpark with a 15-minute inactivity session window so related observations become closed activity sessions.</p></div>'
        '<div class="al-card"><h4>02 · One missing response ≠ departed aircraft</h4><p>Receivers drop packets and APIs flicker. A local SQLite snapshot tracker compares consecutive successful polls and marks an aircraft no longer observed only after 3 consecutive misses — describing API visibility, not physical geofence exit.</p></div>'
        '<div class="al-card"><h4>03 · Late arrivals &amp; malformed payloads</h4><p>Event time often lags processing time, and state vectors arrive missing coordinates. Invalid records go to a Kafka dead-letter topic, while Spark pairs event-time timestamps with a 10-minute watermark.</p></div>'
        '<div class="al-card"><h4>04 · Zero-dollar, inspectable analytics</h4><p>Managed cloud brokers and warehouses rack up bills for portfolio projects. Airlytics keeps the entire active runtime local with Docker, Apache Kafka (KRaft), PySpark, Parquet, DuckDB, dbt Core, and Streamlit.</p></div>'
        '</div>'
    )

    render_pipeline_diagram()

    # Live filesystem readiness probe
    render_section_header("Local pipeline readiness check", "REAL FILESYSTEM STATE")
    artifacts = inspect_local_artifacts()
    for art in artifacts:
        badge_cls = "al-pill-live" if art["ready"] else "al-pill-demo"
        badge_txt = "READY" if art["ready"] else "NOT YET BUILT"
        render_html(
            f'<div class="al-artifact">'
            f'<div><div class="al-artifact-name">{escape(art["name"])}</div>'
            f'<div class="al-artifact-path">{escape(art["path"])} · {escape(art["detail"])}</div></div>'
            f'<span class="al-pill {badge_cls}">{badge_txt}</span>'
            f'</div>'
        )

    # Interactive Data Transformation Explorer
    render_section_header("Data transformation explorer", "OBSERVATION → BRONZE → SILVER → MART")
    layer_choice = st.radio(
        "Inspect layer",
        ["1. OpenSky Observation", "2. Bronze Ping (Parquet)", "3. Silver Session (Spark)", "4. Daily Mart (dbt / DuckDB)"],
        horizontal=True,
        label_visibility="collapsed",
    )
    sample_ping_dict: Dict[str, Any] = {
        "icao24": "484163",
        "callsign": "KLM108",
        "origin_country": "Netherlands",
        "latitude": 52.3105,
        "longitude": 4.7683,
        "baro_altitude": 10200.0,
        "geo_altitude": 10420.0,
        "velocity": 234.5,
        "true_track": 112.0,
        "vertical_rate": 0.3,
        "squawk": "1000",
        "position_source": 0,
        "event_timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if not pings_df.empty:
        r0 = pings_df.iloc[0]
        sample_ping_dict = {
            "icao24": r0["icao24"],
            "callsign": r0["callsign"],
            "origin_country": r0["origin_country"],
            "latitude": float(r0["latitude"]),
            "longitude": float(r0["longitude"]),
            "baro_altitude": None if pd.isna(r0["altitude_baro_m"]) else float(r0["altitude_baro_m"]),
            "geo_altitude": None if pd.isna(r0["geo_altitude_m"]) else float(r0["geo_altitude_m"]),
            "velocity": None if pd.isna(r0["velocity_ms"]) else float(r0["velocity_ms"]),
            "true_track": None if pd.isna(r0["heading_deg"]) else float(r0["heading_deg"]),
            "vertical_rate": None if pd.isna(r0["vertical_rate_ms"]) else float(r0["vertical_rate_ms"]),
            "squawk": None if r0["squawk"] == "—" else r0["squawk"],
            "position_source": int(r0["position_source"]),
            "event_timestamp": str(r0["event_timestamp"]),
        }

    layer_docs = {
        "1. OpenSky Observation": (
            "Normalised event published to Kafka topic `raw-flight-pings` keyed by `icao24`.",
            sample_ping_dict,
        ),
        "2. Bronze Ping (Parquet)": (
            "Spark parses JSON, validates coordinates, removes natural-key duplicates (`icao24 + event_time + lat + lon`), and persists immutable Snappy Parquet rows.",
            {k: v for k, v in sample_ping_dict.items() if k in ("icao24", "callsign", "origin_country", "latitude", "longitude", "baro_altitude", "velocity", "event_timestamp")},
        ),
        "3. Silver Session (Spark)": (
            "Spark groups pings per `icao24` with a 15-minute inactivity gap. Sessions only emit to `data/silver/aircraft-sessions` once the 10-minute event-time watermark closes them.",
            {
                "flight_leg_id": "md5(icao24 + session.start)",
                "icao24": sample_ping_dict["icao24"],
                "callsign": sample_ping_dict["callsign"],
                "origin_country": sample_ping_dict["origin_country"],
                "session_start": "2026-12-24T08:10:00Z",
                "session_end": "2026-12-24T08:34:20Z",
                "duration_minutes": 24.3,
                "ping_count": 19,
                "max_altitude_m": sample_ping_dict["baro_altitude"],
                "avg_velocity_ms": sample_ping_dict["velocity"],
            },
        ),
        "4. Daily Mart (dbt / DuckDB)": (
            "dbt aggregates closed sessions by `operating_date`, `callsign`, and `origin_country` (`fact_route_agg`). It deliberately does NOT invent origin/destination airport routes.",
            {
                "operating_date": "2026-12-24",
                "callsign": sample_ping_dict["callsign"],
                "origin_country": sample_ping_dict["origin_country"],
                "session_count": 1,
                "avg_session_minutes": 24.3,
                "avg_speed_mps": sample_ping_dict["velocity"],
                "max_altitude_m": sample_ping_dict["baro_altitude"],
                "observed_ping_count": 19,
            },
        ),
    }
    desc_text, json_obj = layer_docs[layer_choice]
    st.caption(desc_text)
    st.code(json.dumps(json_obj, indent=2), language="json")

    render_section_header("Honest project scope", "BUILT VS INTENTIONALLY WITHHELD")
    render_html(
        '<div class="al-grid-2">'
        '<div class="al-card" style="border-color:rgba(52,211,153,0.35)">'
        '<h4 style="color:var(--al-emerald)">Built in the active local runtime</h4>'
        '<p>• OpenSky REST poller with retry/backoff &amp; coordinate validation<br>'
        '• SQLite 3-miss snapshot comparison emitting visibility-change events<br>'
        '• Apache Kafka (KRaft) + dead-letter topic routing<br>'
        '• PySpark event-time dedup, 10m watermark &amp; 15m session windows<br>'
        '• Bronze &amp; Silver Parquet storage + DuckDB/dbt Core marts &amp; tests<br>'
        '• Deterministic fixture CI integration check &amp; interactive portal</p>'
        '</div>'
        '<div class="al-card" style="border-color:rgba(251,191,36,0.35)">'
        '<h4 style="color:var(--al-amber)">Intentionally withheld / next milestones</h4>'
        '<p>• Takeoff &amp; landing event classification (needs validated trajectory logic)<br>'
        '• Airport-to-airport route claims (OpenSky pings omit scheduled O/D)<br>'
        '• Production throughput / latency SLAs (needs sustained live soak runs)<br>'
        '• Restart &amp; replay duplicate benchmarks on local hardware<br>'
        '• Legacy GCP Terraform/Dataflow/Dataform archived as reference only</p>'
        '</div>'
        '</div>'
    )

# =============================================================================
# TAB 5: DATA QUALITY & SCHEMA
# =============================================================================
with tab_quality:
    render_section_header("Snapshot ingestion & validation funnel", "LIVE POLL DIAGNOSTICS")
    if poll_meta:
        raw_n = poll_meta.get("total_states_received", 0)
        valid_n = poll_meta.get("valid_count", 0)
        dlq_n = poll_meta.get("deadletter_count", 0)
        rate = f"{(valid_n / raw_n * 100):.1f}%" if raw_n else "—"
        render_kpi_strip([
            {"label": "Raw State Vectors", "value": f"{raw_n:,}", "sub": "Returned by OpenSky", "tone": THEME.accent},
            {"label": "Accepted Valid Pings", "value": f"{valid_n:,}", "sub": f"Pass rate: {rate}", "tone": THEME.emerald},
            {"label": "Rejected / DLQ", "value": f"{dlq_n:,}", "sub": "Missing/invalid coords or shape", "tone": THEME.rose},
            {"label": "API Latency", "value": f"{int(poll_meta.get('api_latency_ms', 0)):,}", "unit": "ms", "sub": f"HTTP {poll_meta.get('status_code')}", "tone": THEME.amber},
            {"label": "Position Sources", "value": f"{pings_df['position_source_label'].nunique() if not pings_df.empty else 0}", "sub": "ADS-B / ASTERIX / MLAT", "tone": THEME.accent_alt},
        ])
        reasons = poll_meta.get("deadletter_reasons") or {}
        if reasons:
            st.caption("Dead-letter rejection reasons in this snapshot:")
            st.dataframe(
                pd.DataFrame([{"Reason": k, "Count": v} for k, v in reasons.items()]),
                width="stretch",
                hide_index=True,
            )
    else:
        render_banner(
            "info",
            "Live poll diagnostics inactive —",
            "Switch to Live OpenSky Feed to inspect real raw-vs-accepted state vector counts, API latency, and dead-letter rejection reasons.",
            badge="SCHEMA VIEW",
        )

    if not pings_df.empty:
        render_section_header("Field completeness in active snapshot", "NON-NULL COVERAGE")
        check_fields = [
            ("Callsign", (pings_df["callsign"] != "UNKNOWN").mean() * 100),
            ("Barometric Altitude", pings_df["altitude_baro_m"].notna().mean() * 100),
            ("Geometric Altitude", pings_df["geo_altitude_m"].notna().mean() * 100),
            ("Ground Velocity", pings_df["velocity_ms"].notna().mean() * 100),
            ("Heading / Track", pings_df["heading_deg"].notna().mean() * 100),
            ("Vertical Rate", pings_df["vertical_rate_ms"].notna().mean() * 100),
            ("Squawk Code", (pings_df["squawk"] != "—").mean() * 100),
            ("Near Hub (≤25 km)", (pings_df["nearest_airport"] != "EN-ROUTE").mean() * 100),
        ]
        comp_df = pd.DataFrame(check_fields, columns=["Field", "Coverage %"])
        fig_comp = px.bar(
            comp_df,
            x="Coverage %",
            y="Field",
            orientation="h",
            range_x=[0, 105],
            text=comp_df["Coverage %"].map(lambda x: f"{x:.1f}%"),
            color="Coverage %",
            color_continuous_scale=[[0, THEME.rose], [0.5, THEME.amber], [1, THEME.emerald]],
        )
        fig_comp.update_traces(textposition="outside")
        fig_comp.update_layout(coloraxis_showscale=False)
        style_plotly_fig(fig_comp, height=300, title="Active snapshot field completeness")
        st.plotly_chart(fig_comp, width="stretch")

    render_section_header("Canonical data dictionary", "NORMALIZEDFLIGHTPING & DBT MARTS")
    schema_rows = [
        ("icao24", "string", "Kafka / Bronze / Silver", "Lowercase 24-bit transponder hex ID (Kafka partition key)"),
        ("callsign", "string", "All layers", "Trimmed flight callsign; empty values shown as UNKNOWN"),
        ("origin_country", "string", "All layers", "Country inferred from ICAO24 registration block"),
        ("latitude / longitude", "float", "Kafka / Bronze", "WGS-84 position; mandatory (null/out-of-range routed to DLQ)"),
        ("baro_altitude / geo_altitude", "float (m)", "Kafka / Bronze", "Barometric & GNSS geometric altitude"),
        ("velocity", "float (m/s)", "Kafka / Bronze / Marts", "Ground speed (converted dynamically to km/h, kts, or m/s)"),
        ("true_track", "float (°)", "Kafka / Bronze", "Clockwise angle from true north (0–360°)"),
        ("vertical_rate", "float (m/s)", "Kafka / Bronze", "Positive = climb, negative = descent (drives flight phase)"),
        ("on_ground", "bool", "Kafka / Bronze", "Surface contact indicator reported by transponder"),
        ("squawk / spi", "string / bool", "Kafka / Bronze", "4-digit ATC transponder code & Special Purpose Indicator"),
        ("position_source", "int", "Kafka / Bronze", "0=ADS-B, 1=ASTERIX, 2=MLAT, 3=FLARM"),
        ("event_timestamp", "ISO-8601 UTC", "All layers", "Observation time (drives 10m watermark & 15m session gap)"),
        ("flight_leg_id", "string (MD5)", "Silver / fact_flight_leg", "Deterministic MD5(icao24 + session.start)"),
        ("duration_minutes / ping_count", "float / int", "Silver / fact_flight_leg", "Closed session duration and deduplicated ping count"),
        ("operating_date / session_count", "date / int", "fact_route_agg", "Daily activity summary (explicitly not airport routes)"),
    ]
    st.dataframe(
        pd.DataFrame(schema_rows, columns=["Field", "Type", "Layer", "Description"]),
        width="stretch",
        hide_index=True,
    )

    with st.expander("Local end-to-end pipeline commands"):
        st.code(
            "# 1. Start local Apache Kafka (KRaft) + Kafka UI\n"
            "docker compose up -d kafka kafka-ui\n\n"
            "# 2. Start OpenSky ingestion producer\n"
            "STREAMING_SINK=kafka python -m ingest.main\n\n"
            "# 3. Start PySpark Structured Streaming job\n"
            "PYTHONPATH=. spark-submit \\\n"
            "  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0 \\\n"
            "  spark/streaming_pipeline.py\n\n"
            "# 4. Materialize DuckDB marts with dbt Core & export static chart JSON\n"
            "make dbt && python scripts/export_case_study_data.py",
            language="bash",
        )

render_footer()
