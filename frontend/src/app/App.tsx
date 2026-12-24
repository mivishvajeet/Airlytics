import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { AppShell } from "../components/layout/AppShell";
import { ErrorBoundary } from "../components/shared/ErrorBoundary";
import { PreferencesProvider } from "./preferences";

const OverviewPage = lazy(() =>
  import("../pages/Overview/OverviewPage").then((m) => ({ default: m.OverviewPage })),
);
const AirspacePage = lazy(() =>
  import("../pages/Airspace/AirspacePage").then((m) => ({ default: m.AirspacePage })),
);
const AircraftPage = lazy(() =>
  import("../pages/Aircraft/AircraftPage").then((m) => ({ default: m.AircraftPage })),
);
const AirportsPage = lazy(() =>
  import("../pages/Airports/AirportsPage").then((m) => ({ default: m.AirportsPage })),
);
const AnalyticsPage = lazy(() =>
  import("../pages/Analytics/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })),
);
const TelemetryPage = lazy(() =>
  import("../pages/Telemetry/TelemetryPage").then((m) => ({ default: m.TelemetryPage })),
);
const ReplayPage = lazy(() =>
  import("../pages/Replay/ReplayPage").then((m) => ({ default: m.ReplayPage })),
);
const PipelinePage = lazy(() =>
  import("../pages/Pipeline/PipelinePage").then((m) => ({ default: m.PipelinePage })),
);
const DataSourcesPage = lazy(() =>
  import("../pages/Sources/DataSourcesPage").then((m) => ({ default: m.DataSourcesPage })),
);
const SettingsPage = lazy(() =>
  import("../pages/Settings/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const CaseStudyPage = lazy(() =>
  import("../pages/CaseStudy/CaseStudyPage").then((m) => ({ default: m.CaseStudyPage })),
);

function RouteFallback() {
  return (
    <div className="space-y-4" aria-live="polite" aria-busy="true">
      <div className="h-8 w-56 animate-pulse rounded-[var(--radius-xs)] bg-[var(--bg-subtle)]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((k) => (
          <div
            key={k}
            className="h-28 animate-pulse rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          />
        ))}
      </div>
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <PreferencesProvider>
          <BrowserRouter>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="/" element={<OverviewPage />} />
                  <Route path="/airspace" element={<AirspacePage />} />
                  <Route path="/aircraft" element={<AircraftPage />} />
                  <Route path="/airports" element={<AirportsPage />} />
                  <Route path="/analytics" element={<AnalyticsPage />} />
                  <Route path="/telemetry" element={<TelemetryPage />} />
                  <Route path="/replay" element={<ReplayPage />} />
                  <Route path="/pipeline" element={<PipelinePage />} />
                  <Route path="/sources" element={<DataSourcesPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/case-study" element={<CaseStudyPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </PreferencesProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
