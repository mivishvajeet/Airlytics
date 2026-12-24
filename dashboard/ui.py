"""Design system, bespoke SVG logo, and safe HTML components for Airlytics.

Important: Streamlit parses Markdown lines with 4+ leading spaces as code blocks.
Every HTML helper here emits flat, unindented HTML via st.html() (when available)
or stripped single-line markup so tags never leak as literal code text.
"""

from __future__ import annotations

from dataclasses import dataclass
from html import escape
import re
from typing import Iterable, Mapping, Optional

import streamlit as st


@dataclass(frozen=True)
class ThemePalette:
    mode: str
    bg: str
    bg_elevated: str
    bg_card: str
    bg_card_hover: str
    bg_subtle: str
    border: str
    border_strong: str
    text: str
    text_secondary: str
    text_muted: str
    accent: str
    accent_soft: str
    accent_alt: str
    emerald: str
    emerald_soft: str
    amber: str
    amber_soft: str
    rose: str
    rose_soft: str
    map_style: str
    plotly_template: str
    grid_color: str
    hero_gradient: str


DARK_THEME = ThemePalette(
    mode="dark",
    bg="#060a13",
    bg_elevated="#0b1222",
    bg_card="rgba(13, 21, 38, 0.86)",
    bg_card_hover="rgba(19, 31, 56, 0.94)",
    bg_subtle="#0f182c",
    border="#1b2942",
    border_strong="#274066",
    text="#f0f5fc",
    text_secondary="#c2cee0",
    text_muted="#7f93b0",
    accent="#38bdf8",
    accent_soft="rgba(56, 189, 248, 0.14)",
    accent_alt="#818cf8",
    emerald="#34d399",
    emerald_soft="rgba(52, 211, 153, 0.14)",
    amber="#fbbf24",
    amber_soft="rgba(251, 191, 36, 0.14)",
    rose="#fb7185",
    rose_soft="rgba(251, 113, 133, 0.14)",
    map_style="carto-darkmatter",
    plotly_template="plotly_dark",
    grid_color="rgba(148, 163, 184, 0.12)",
    hero_gradient="linear-gradient(135deg, #0b162c 0%, #0f1f3d 48%, #091326 100%)",
)

LIGHT_THEME = ThemePalette(
    mode="light",
    bg="#f4f7fb",
    bg_elevated="#ffffff",
    bg_card="#ffffff",
    bg_card_hover="#f8fbff",
    bg_subtle="#edf2f8",
    border="#d8e1ed",
    border_strong="#b6c6db",
    text="#0b1628",
    text_secondary="#33455f",
    text_muted="#5b6f8a",
    accent="#0284c7",
    accent_soft="rgba(2, 132, 199, 0.11)",
    accent_alt="#4f46e5",
    emerald="#059669",
    emerald_soft="rgba(5, 150, 105, 0.11)",
    amber="#b45309",
    amber_soft="rgba(180, 83, 9, 0.12)",
    rose="#be123c",
    rose_soft="rgba(190, 18, 60, 0.11)",
    map_style="carto-positron",
    plotly_template="plotly_white",
    grid_color="rgba(15, 23, 42, 0.08)",
    hero_gradient="linear-gradient(135deg, #0f1e38 0%, #152b4f 55%, #0c182f 100%)",
)


def get_theme(mode: str) -> ThemePalette:
    return LIGHT_THEME if mode == "light" else DARK_THEME


def render_html(markup: str) -> None:
    """Safely render raw HTML without CommonMark code-block indentation bugs."""
    compact = re.sub(r"\n\s*", " ", markup).strip()
    if hasattr(st, "html"):
        st.html(compact)
    else:
        st.markdown(compact, unsafe_allow_html=True)


def logo_svg(size: int = 44, animated: bool = True) -> str:
    sweep_class = "al-logo-sweep" if animated else ""
    beacon_class = "al-logo-beacon" if animated else ""
    return (
        f'<svg class="al-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" '
        f'width="{size}" height="{size}" role="img" aria-label="Airlytics logo">'
        '<defs>'
        '<linearGradient id="al-bg-g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">'
        '<stop offset="0%" stop-color="#10203d"/><stop offset="100%" stop-color="#071020"/>'
        '</linearGradient>'
        '<linearGradient id="al-wing-g" x1="16" y1="48" x2="48" y2="14" gradientUnits="userSpaceOnUse">'
        '<stop offset="0%" stop-color="#0284c7"/><stop offset="55%" stop-color="#38bdf8"/>'
        '<stop offset="100%" stop-color="#34d399"/>'
        '</linearGradient>'
        '<linearGradient id="al-sw-g" x1="32" y1="32" x2="54" y2="10" gradientUnits="userSpaceOnUse">'
        '<stop offset="0%" stop-color="#38bdf8" stop-opacity="0"/>'
        '<stop offset="100%" stop-color="#38bdf8" stop-opacity="0.38"/>'
        '</linearGradient>'
        '</defs>'
        '<rect x="2" y="2" width="60" height="60" rx="16" fill="url(#al-bg-g)" stroke="#24406b" stroke-width="1.5"/>'
        '<circle cx="32" cy="32" r="21" fill="none" stroke="#38bdf8" stroke-opacity="0.18" stroke-width="1"/>'
        '<circle cx="32" cy="32" r="13" fill="none" stroke="#38bdf8" stroke-opacity="0.13" stroke-width="1" stroke-dasharray="2 3"/>'
        f'<g class="{sweep_class}"><path d="M32 32 L32 11 A21 21 0 0 1 51 23 Z" fill="url(#al-sw-g)"/></g>'
        '<path d="M11 32 H16 M48 32 H53 M32 11 V16 M32 48 V53" stroke="#38bdf8" stroke-opacity="0.3" stroke-width="1.2" stroke-linecap="round"/>'
        '<path d="M32 13 L47 46 L37 41.5 L32 29.5 L27 41.5 L17 46 Z" fill="url(#al-wing-g)"/>'
        '<path d="M21 43 Q32 34 49 20" fill="none" stroke="#e0f2fe" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="1.5 3.2" stroke-opacity="0.88"/>'
        f'<circle class="{beacon_class}" cx="49" cy="20" r="3.2" fill="#34d399" stroke="#081020" stroke-width="1.4"/>'
        '</svg>'
    )


def inject_css(theme: ThemePalette) -> None:
    """Inject the Airlytics design system stylesheet."""
    css = f"""
<style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap');

:root {{
  --al-bg: {theme.bg};
  --al-bg-elev: {theme.bg_elevated};
  --al-card: {theme.bg_card};
  --al-card-hover: {theme.bg_card_hover};
  --al-subtle: {theme.bg_subtle};
  --al-border: {theme.border};
  --al-border-strong: {theme.border_strong};
  --al-text: {theme.text};
  --al-text-2: {theme.text_secondary};
  --al-muted: {theme.text_muted};
  --al-accent: {theme.accent};
  --al-accent-soft: {theme.accent_soft};
  --al-accent-alt: {theme.accent_alt};
  --al-emerald: {theme.emerald};
  --al-emerald-soft: {theme.emerald_soft};
  --al-amber: {theme.amber};
  --al-amber-soft: {theme.amber_soft};
  --al-rose: {theme.rose};
  --al-rose-soft: {theme.rose_soft};
  --al-font-display: "Space Grotesk", "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  --al-font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --al-font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}}

/* Hide Streamlit default chrome cleanly while keeping spinner visible during fetches */
#MainMenu, footer, [data-testid="stDecoration"], .stDeployButton,
header[data-testid="stHeader"] {{
  visibility: hidden !important;
  height: 0 !important;
}}
[data-testid="stToolbar"] {{ display: none !important; }}

html, body, [data-testid="stAppViewContainer"], [data-testid="stApp"],
section[data-testid="stMain"], .main {{
  background-color: var(--al-bg) !important;
  color: var(--al-text) !important;
  font-family: var(--al-font-sans) !important;
}}

[data-testid="stAppViewContainer"]::before {{
  content: "";
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background-image:
    radial-gradient(ellipse 800px 420px at 14% -5%, rgba(56, 189, 248, 0.08), transparent 60%),
    radial-gradient(ellipse 700px 380px at 88% 8%, rgba(52, 211, 153, 0.05), transparent 58%);
}}

.block-container {{
  position: relative;
  z-index: 1;
  padding: 1.2rem 2rem 3.5rem !important;
  max-width: 1480px !important;
}}

/* Keyframe animations */
@keyframes al-radar-spin {{
  from {{ transform: rotate(0deg); }}
  to {{ transform: rotate(360deg); }}
}}
@keyframes al-pulse {{
  0% {{ transform: scale(0.92); opacity: 0.9; box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.55); }}
  70% {{ transform: scale(1); opacity: 1; box-shadow: 0 0 0 9px rgba(52, 211, 153, 0); }}
  100% {{ transform: scale(0.92); opacity: 0.9; box-shadow: 0 0 0 0 rgba(52, 211, 153, 0); }}
}}
@keyframes al-rise {{
  from {{ opacity: 0; transform: translateY(10px); }}
  to {{ opacity: 1; transform: translateY(0); }}
}}
@keyframes al-flow {{
  0% {{ background-position: 0% 50%; }}
  100% {{ background-position: 200% 50%; }}
}}
@keyframes al-beacon {{
  0%, 100% {{ opacity: 1; }}
  50% {{ opacity: 0.45; }}
}}

.al-logo {{ flex-shrink: 0; display: block; }}
.al-logo-sweep {{ transform-origin: 32px 32px; animation: al-radar-spin 8s linear infinite; }}
.al-logo-beacon {{ animation: al-beacon 2.2s ease-in-out infinite; }}

@media (prefers-reduced-motion: reduce) {{
  .al-logo-sweep, .al-logo-beacon, .al-dot-live, .al-anim, .al-pipe-track {{
    animation: none !important;
    transition: none !important;
  }}
}}

/* Top brand header */
.al-topbar {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
  padding: 16px 22px;
  margin-bottom: 14px;
  background: var(--al-card);
  border: 1px solid var(--al-border);
  border-radius: 16px;
  backdrop-filter: blur(12px);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16);
  animation: al-rise 0.45s cubic-bezier(.22, 1, .36, 1) both;
}}
.al-brand {{ display: flex; align-items: center; gap: 14px; }}
.al-wordmark {{
  font-family: var(--al-font-display);
  font-size: 1.45rem;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--al-text);
  line-height: 1.05;
}}
.al-tagline {{
  font-size: 0.78rem;
  color: var(--al-muted);
  margin-top: 3px;
  letter-spacing: 0.01em;
}}
.al-status-cluster {{
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}}
.al-pill {{
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 999px;
  font-family: var(--al-font-mono);
  font-size: 0.71rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  border: 1px solid var(--al-border);
  background: var(--al-subtle);
  color: var(--al-text-2);
  white-space: nowrap;
}}
.al-pill-live {{ background: var(--al-emerald-soft); border-color: rgba(52, 211, 153, 0.35); color: var(--al-emerald); }}
.al-pill-demo {{ background: var(--al-amber-soft); border-color: rgba(251, 191, 36, 0.4); color: var(--al-amber); }}
.al-pill-offline {{ background: var(--al-rose-soft); border-color: rgba(251, 113, 133, 0.4); color: var(--al-rose); }}
.al-pill-info {{ background: var(--al-accent-soft); border-color: rgba(56, 189, 248, 0.35); color: var(--al-accent); }}

.al-dot {{ width: 8px; height: 8px; border-radius: 50%; display: inline-block; background: currentColor; }}
.al-dot-live {{ animation: al-pulse 2s infinite; }}

/* Banner notices */
.al-banner {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 11px 16px;
  margin: 6px 0 16px;
  border-radius: 12px;
  font-size: 0.82rem;
  line-height: 1.45;
  border: 1px solid var(--al-border);
  background: var(--al-subtle);
  color: var(--al-text-2);
}}
.al-banner strong {{ color: var(--al-text); }}
.al-banner-demo {{ background: var(--al-amber-soft); border-color: rgba(251, 191, 36, 0.38); color: var(--al-text); }}
.al-banner-offline {{ background: var(--al-rose-soft); border-color: rgba(251, 113, 133, 0.38); color: var(--al-text); }}
.al-banner-info {{ background: var(--al-accent-soft); border-color: rgba(56, 189, 248, 0.32); color: var(--al-text); }}

/* KPI cards */
.al-kpi-grid {{
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  margin: 6px 0 20px;
}}
@media (max-width: 1100px) {{ .al-kpi-grid {{ grid-template-columns: repeat(3, minmax(0, 1fr)); }} }}
@media (max-width: 680px) {{ .al-kpi-grid {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }} }}

.al-kpi {{
  position: relative;
  overflow: hidden;
  padding: 16px 18px 15px;
  border-radius: 14px;
  background: var(--al-card);
  border: 1px solid var(--al-border);
  transition: transform 0.2s ease, border-color 0.2s ease, background-color 0.2s ease;
  animation: al-rise 0.5s cubic-bezier(.22, 1, .36, 1) both;
}}
.al-kpi:hover {{
  transform: translateY(-2px);
  border-color: var(--al-border-strong);
  background: var(--al-card-hover);
}}
.al-kpi::before {{
  content: "";
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 2px;
  background: var(--kpi-tone, var(--al-accent));
  opacity: 0.85;
}}
.al-kpi-label {{
  font-family: var(--al-font-mono);
  font-size: 0.67rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--al-muted);
  font-weight: 600;
}}
.al-kpi-value {{
  font-family: var(--al-font-display);
  font-size: 1.9rem;
  font-weight: 700;
  letter-spacing: -0.035em;
  color: var(--al-text);
  margin-top: 6px;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}}
.al-kpi-unit {{
  font-family: var(--al-font-mono);
  font-size: 0.82rem;
  font-weight: 500;
  color: var(--al-muted);
  margin-left: 4px;
}}
.al-kpi-sub {{
  font-size: 0.74rem;
  color: var(--al-text-2);
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-variant-numeric: tabular-nums;
}}

/* Section headers & cards */
.al-section-head {{
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin: 14px 0 10px;
}}
.al-section-title {{
  font-family: var(--al-font-display);
  font-size: 1.08rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--al-text);
}}
.al-section-meta {{
  font-family: var(--al-font-mono);
  font-size: 0.7rem;
  color: var(--al-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}}
.al-card {{
  background: var(--al-card);
  border: 1px solid var(--al-border);
  border-radius: 14px;
  padding: 18px 20px;
  margin-bottom: 12px;
  transition: border-color 0.2s ease;
}}
.al-card:hover {{ border-color: var(--al-border-strong); }}
.al-card h4 {{
  font-family: var(--al-font-display);
  font-size: 0.96rem;
  font-weight: 600;
  color: var(--al-text);
  margin: 0 0 6px;
}}
.al-card p {{
  font-size: 0.84rem;
  color: var(--al-text-2);
  line-height: 1.55;
  margin: 0;
}}

/* Aircraft Inspector Card */
.al-inspector {{
  background: var(--al-card);
  border: 1px solid var(--al-border-strong);
  border-radius: 14px;
  padding: 18px 20px;
  margin: 10px 0 14px;
}}
.al-inspector-head {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--al-border);
  margin-bottom: 14px;
}}
.al-callsign {{
  font-family: var(--al-font-display);
  font-size: 1.35rem;
  font-weight: 700;
  color: var(--al-text);
  letter-spacing: -0.02em;
}}
.al-icao {{
  font-family: var(--al-font-mono);
  font-size: 0.78rem;
  color: var(--al-accent);
  margin-left: 8px;
}}
.al-spec-grid {{
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}}
@media (max-width: 900px) {{ .al-spec-grid {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }} }}
.al-spec {{
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--al-subtle);
  border: 1px solid var(--al-border);
}}
.al-spec-k {{
  font-family: var(--al-font-mono);
  font-size: 0.64rem;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--al-muted);
}}
.al-spec-v {{
  font-family: var(--al-font-mono);
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--al-text);
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}}

/* Hero banner on Why Airlytics tab */
.al-hero {{
  position: relative;
  overflow: hidden;
  padding: 28px 30px;
  border-radius: 18px;
  background: {theme.hero_gradient};
  border: 1px solid rgba(56, 189, 248, 0.25);
  color: #f8fafc;
  margin-bottom: 18px;
}}
.al-hero-kicker {{
  font-family: var(--al-font-mono);
  font-size: 0.7rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #38bdf8;
  margin-bottom: 8px;
}}
.al-hero h2 {{
  font-family: var(--al-font-display);
  font-size: clamp(1.6rem, 2.8vw, 2.2rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.12;
  margin: 0 0 10px;
  color: #f8fafc;
}}
.al-hero p {{
  max-width: 780px;
  font-size: 0.94rem;
  line-height: 1.6;
  color: #cbd5e1;
  margin: 0;
}}

/* Animated pipeline diagram */
.al-pipe-wrap {{
  background: var(--al-card);
  border: 1px solid var(--al-border);
  border-radius: 16px;
  padding: 20px;
  margin: 10px 0 18px;
}}
.al-pipe-track {{
  height: 3px;
  border-radius: 99px;
  margin: 10px 0 16px;
  background: linear-gradient(90deg, rgba(56,189,248,0.18), #38bdf8, #34d399, rgba(56,189,248,0.18));
  background-size: 200% 100%;
  animation: al-flow 3.4s linear infinite;
}}
.al-pipe-grid {{
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}}
@media (max-width: 1120px) {{ .al-pipe-grid {{ grid-template-columns: repeat(4, minmax(0, 1fr)); }} }}
@media (max-width: 680px) {{ .al-pipe-grid {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }} }}
.al-stage {{
  padding: 13px 12px;
  border-radius: 12px;
  background: var(--al-subtle);
  border: 1px solid var(--al-border);
  transition: transform 0.18s ease, border-color 0.18s ease;
}}
.al-stage:hover {{ transform: translateY(-2px); border-color: var(--al-accent); }}
.al-stage-num {{
  font-family: var(--al-font-mono);
  font-size: 0.63rem;
  letter-spacing: 0.08em;
  color: var(--al-accent);
  font-weight: 700;
}}
.al-stage-name {{
  font-family: var(--al-font-display);
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--al-text);
  margin: 5px 0 4px;
}}
.al-stage-desc {{
  font-size: 0.72rem;
  color: var(--al-text-2);
  line-height: 1.4;
}}
.al-stage-tag {{
  display: inline-block;
  margin-top: 8px;
  padding: 2px 7px;
  border-radius: 5px;
  font-family: var(--al-font-mono);
  font-size: 0.62rem;
  font-weight: 600;
  background: var(--al-accent-soft);
  color: var(--al-accent);
}}

/* Problem / tradeoff grid */
.al-grid-3 {{
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}}
.al-grid-2 {{
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}}
@media (max-width: 900px) {{ .al-grid-3, .al-grid-2 {{ grid-template-columns: 1fr; }} }}

/* Artifact readiness rows */
.al-artifact {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border-radius: 10px;
  border: 1px solid var(--al-border);
  background: var(--al-subtle);
  margin-bottom: 8px;
}}
.al-artifact-name {{ font-family: var(--al-font-mono); font-size: 0.79rem; font-weight: 600; color: var(--al-text); }}
.al-artifact-path {{ font-family: var(--al-font-mono); font-size: 0.69rem; color: var(--al-muted); margin-top: 2px; }}

/* Streamlit widget polish */
div[data-baseweb="select"] > div,
div[data-testid="stTextInput"] input {{
  background-color: var(--al-subtle) !important;
  border-color: var(--al-border) !important;
  color: var(--al-text) !important;
  border-radius: 10px !important;
}}
.stButton > button {{
  border-radius: 10px !important;
  border: 1px solid var(--al-border-strong) !important;
  background: var(--al-subtle) !important;
  color: var(--al-text) !important;
  font-weight: 600 !important;
  font-size: 0.82rem !important;
  transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease !important;
}}
.stButton > button:hover {{
  border-color: var(--al-accent) !important;
  background: var(--al-accent-soft) !important;
  color: var(--al-text) !important;
  transform: translateY(-1px);
}}

/* Tabs styling */
[data-testid="stTabs"] [data-baseweb="tab-list"] {{
  gap: 6px;
  border-bottom: 1px solid var(--al-border);
  padding-bottom: 6px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}}
button[data-baseweb="tab"] {{
  background: transparent !important;
  color: var(--al-muted) !important;
  font-family: var(--al-font-display) !important;
  font-size: 0.88rem !important;
  font-weight: 600 !important;
  padding: 0.5rem 0.95rem !important;
  border: 1px solid transparent !important;
  border-radius: 10px !important;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease !important;
}}
button[data-baseweb="tab"]:hover {{
  color: var(--al-text) !important;
  background: var(--al-subtle) !important;
}}
button[data-baseweb="tab"][aria-selected="true"] {{
  color: var(--al-accent) !important;
  background: var(--al-accent-soft) !important;
  border-color: rgba(56, 189, 248, 0.35) !important;
}}
button[data-baseweb="tab"] [data-testid="stMarkdownContainer"] p {{
  font-size: 0.88rem !important;
  font-weight: 600 !important;
}}
[data-baseweb="tab-highlight"] {{ display: none !important; }}

/* Dataframes & expander polish */
[data-testid="stDataFrame"] {{
  border: 1px solid var(--al-border);
  border-radius: 12px;
  overflow: hidden;
}}
div[data-testid="stMetric"] {{
  background: var(--al-card);
  border: 1px solid var(--al-border);
  border-radius: 12px;
  padding: 12px 14px;
}}
.al-empty {{
  text-align: center;
  padding: 36px 24px;
  border-radius: 14px;
  border: 1px dashed var(--al-border-strong);
  background: var(--al-subtle);
  color: var(--al-text-2);
  margin: 10px 0 16px;
}}
.al-empty strong {{ display: block; font-family: var(--al-font-display); font-size: 1rem; color: var(--al-text); margin-bottom: 6px; }}
.al-empty code {{
  background: var(--al-card);
  padding: 2px 7px;
  border-radius: 5px;
  border: 1px solid var(--al-border);
  font-family: var(--al-font-mono);
  font-size: 0.78rem;
  color: var(--al-accent);
}}
.al-footer {{
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--al-border);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  font-family: var(--al-font-mono);
  font-size: 0.7rem;
  color: var(--al-muted);
}}
.al-footer a {{ color: var(--al-accent); text-decoration: none; }}
.al-footer a:hover {{ text-decoration: underline; }}
</style>
"""
    render_html(css)


def render_topbar(
    source_label: str,
    status_kind: str,
    status_text: str,
    capture_label: str,
    region_label: str,
) -> None:
    """Render the brand header with the bespoke animated Airlytics SVG logo."""
    pill_class = {
        "live": "al-pill-live",
        "demo": "al-pill-demo",
        "offline": "al-pill-offline",
    }.get(status_kind, "al-pill-info")
    dot_class = "al-dot al-dot-live" if status_kind == "live" else "al-dot"
    animated = status_kind in ("live", "demo")

    render_html(
        f'<header class="al-topbar">'
        f'<div class="al-brand">{logo_svg(44, animated=animated)}'
        f'<div><div class="al-wordmark">Airlytics</div>'
        f'<div class="al-tagline">Real-time ADS-B airspace telemetry &amp; local-first streaming analytics</div></div></div>'
        f'<div class="al-status-cluster">'
        f'<span class="al-pill {pill_class}"><span class="{dot_class}"></span>{escape(status_text)}</span>'
        f'<span class="al-pill">{escape(region_label)}</span>'
        f'<span class="al-pill">{escape(source_label)}</span>'
        f'<span class="al-pill">{escape(capture_label)}</span>'
        f'</div></header>'
    )


def render_kpi_strip(items: Iterable[Mapping[str, str]]) -> None:
    """Render a 5-column responsive KPI grid with accent top bars."""
    cards = []
    for idx, item in enumerate(items):
        tone = escape(item.get("tone", "#38bdf8"))
        unit_html = (
            f'<span class="al-kpi-unit">{escape(item["unit"])}</span>'
            if item.get("unit")
            else ""
        )
        delay = idx * 45
        cards.append(
            f'<div class="al-kpi" style="--kpi-tone:{tone};animation-delay:{delay}ms">'
            f'<div class="al-kpi-label">{escape(item["label"])}</div>'
            f'<div class="al-kpi-value">{escape(item["value"])}{unit_html}</div>'
            f'<div class="al-kpi-sub">{escape(item["sub"])}</div>'
            f'</div>'
        )
    render_html(f'<section class="al-kpi-grid">{"".join(cards)}</section>')


def render_banner(kind: str, title: str, body: str, badge: Optional[str] = None) -> None:
    cls = {
        "demo": "al-banner al-banner-demo",
        "offline": "al-banner al-banner-offline",
        "info": "al-banner al-banner-info",
    }.get(kind, "al-banner")
    badge_html = (
        f'<span class="al-pill al-pill-{escape(kind if kind in ("demo", "offline", "live") else "info")}">'
        f'{escape(badge)}</span>'
        if badge
        else ""
    )
    render_html(
        f'<div class="{cls}"><div><strong>{escape(title)}</strong> {escape(body)}</div>{badge_html}</div>'
    )


def render_section_header(title: str, meta: str = "") -> None:
    meta_html = f'<span class="al-section-meta">{escape(meta)}</span>' if meta else ""
    render_html(
        f'<div class="al-section-head"><span class="al-section-title">{escape(title)}</span>{meta_html}</div>'
    )


def render_empty_state(title: str, body: str, command: Optional[str] = None) -> None:
    cmd_html = f'<div style="margin-top:10px"><code>{escape(command)}</code></div>' if command else ""
    render_html(f'<div class="al-empty"><strong>{escape(title)}</strong>{escape(body)}{cmd_html}</div>')


def render_pipeline_diagram() -> None:
    stages = [
        ("01", "OpenSky API", "REST state vectors inside the selected corridor bounding box.", "SOURCE"),
        ("02", "Python + SQLite", "Normalizes fields, validates coords, tracks 3-miss visibility.", "INGEST"),
        ("03", "Apache Kafka", "KRaft broker buffers valid pings & routes bad payloads to DLQ.", "BUFFER"),
        ("04", "PySpark Stream", "10m event-time watermark, dedup & 15m inactivity sessions.", "STREAM"),
        ("05", "Parquet Lake", "Immutable Bronze pings & watermark-closed Silver sessions.", "STORAGE"),
        ("06", "DuckDB + dbt", "Local analytical warehouse building tested daily activity marts.", "MODEL"),
        ("07", "Airlytics Portal", "Live snapshot radar kept strictly separate from curated marts.", "PORTAL"),
    ]
    nodes = "".join(
        f'<div class="al-stage">'
        f'<div class="al-stage-num">STAGE {n}</div>'
        f'<div class="al-stage-name">{escape(name)}</div>'
        f'<div class="al-stage-desc">{escape(desc)}</div>'
        f'<span class="al-stage-tag">{escape(tag)}</span>'
        f'</div>'
        for n, name, desc, tag in stages
    )
    render_html(
        '<div class="al-pipe-wrap">'
        '<div class="al-section-head" style="margin-top:0">'
        '<span class="al-section-title">Active $0 local-first data pipeline</span>'
        '<span class="al-section-meta">DOCKER + PYTHON · NO CLOUD BILLING</span>'
        '</div>'
        '<div class="al-pipe-track"></div>'
        f'<div class="al-pipe-grid">{nodes}</div>'
        '</div>'
    )


def render_footer() -> None:
    render_html(
        '<footer class="al-footer">'
        '<span>AIRLYTICS · LOCAL-FIRST FLIGHT TELEMETRY &amp; ANALYTICS</span>'
        '<span>OpenSky REST · Kafka KRaft · PySpark · Parquet · DuckDB · dbt Core · Streamlit · '
        '<a href="https://github.com/mivishvajeet/Airlytics" target="_blank" rel="noreferrer">GitHub ↗</a></span>'
        '</footer>'
    )
