import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { AltitudeUnit, SpeedUnit, ThemeMode } from "../types/airlytics";

interface PreferencesContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  speedUnit: SpeedUnit;
  setSpeedUnit: (unit: SpeedUnit) => void;
  altitudeUnit: AltitudeUnit;
  setAltitudeUnit: (unit: AltitudeUnit) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  selectedIcao24: string | null;
  setSelectedIcao24: (icao24: string | null) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function readStorage<T extends string>(key: string, allowed: ReadonlyArray<T>, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw && (allowed as ReadonlyArray<string>).includes(raw)) {
      return raw as T;
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
  return fallback;
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    readStorage("airlytics.theme", ["light", "dark"], "light"),
  );
  const [speedUnit, setSpeedUnitState] = useState<SpeedUnit>(() =>
    readStorage("airlytics.speedUnit", ["kts", "km/h", "m/s"], "kts"),
  );
  const [altitudeUnit, setAltitudeUnitState] = useState<AltitudeUnit>(() =>
    readStorage("airlytics.altitudeUnit", ["ft", "m"], "ft"),
  );
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("airlytics.sidebarCollapsed") === "true";
    } catch {
      return false;
    }
  });
  const [selectedIcao24, setSelectedIcao24] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("airlytics.theme", theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  const setTheme = (mode: ThemeMode) => setThemeState(mode);
  const toggleTheme = () => setThemeState((prev) => (prev === "light" ? "dark" : "light"));

  const setSpeedUnit = (unit: SpeedUnit) => {
    setSpeedUnitState(unit);
    try {
      window.localStorage.setItem("airlytics.speedUnit", unit);
    } catch {
      // Ignore
    }
  };

  const setAltitudeUnit = (unit: AltitudeUnit) => {
    setAltitudeUnitState(unit);
    try {
      window.localStorage.setItem("airlytics.altitudeUnit", unit);
    } catch {
      // Ignore
    }
  };

  const setSidebarCollapsed = (collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    try {
      window.localStorage.setItem("airlytics.sidebarCollapsed", String(collapsed));
    } catch {
      // Ignore
    }
  };

  const toggleSidebar = () => setSidebarCollapsed(!sidebarCollapsed);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      speedUnit,
      setSpeedUnit,
      altitudeUnit,
      setAltitudeUnit,
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebar,
      selectedIcao24,
      setSelectedIcao24,
    }),
    [theme, speedUnit, altitudeUnit, sidebarCollapsed, selectedIcao24],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error("usePreferences must be used inside PreferencesProvider");
  }
  return ctx;
}
