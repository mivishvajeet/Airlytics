import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE_URL = process.env.PORTAL_URL || "http://127.0.0.1:5173";
const SHOT_DIR = process.env.SCREENSHOT_DIR || "";
const EXPECT_LIVE_AIRSPACE = process.env.EXPECT_LIVE_AIRSPACE !== "0";
const EXPECT_LIVE_PIPELINE = process.env.EXPECT_LIVE_PIPELINE !== "0";

function findCachedChromium() {
  const explicit = process.env.CHROMIUM_EXECUTABLE_PATH;
  if (explicit && fs.existsSync(explicit)) return explicit;

  const cacheRoots = [
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ];
  for (const cacheRoot of cacheRoots) {
    if (!fs.existsSync(cacheRoot)) continue;
    for (const entry of fs.readdirSync(cacheRoot).sort().reverse()) {
      const candidates = [
        path.join(cacheRoot, entry, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"),
        path.join(cacheRoot, entry, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        path.join(cacheRoot, entry, "chrome-linux", "chrome"),
        path.join(cacheRoot, entry, "chrome-headless-shell-linux64", "chrome-headless-shell"),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
    }
  }
  return undefined;
}

const ROUTES = [
  { path: "/", heading: "Airspace Operations", shot: "01-overview-light.png" },
  { path: "/airspace", heading: "Live Airspace Explorer", shot: "02-airspace-light.png" },
  { path: "/aircraft", heading: "Aircraft Explorer", shot: "03-aircraft.png" },
  { path: "/airports", heading: "Airport Intelligence", shot: "04-airports.png" },
  { path: "/analytics", heading: "Traffic Analytics", shot: "05-analytics.png" },
  { path: "/telemetry", heading: "Telemetry Explorer" },
  { path: "/replay", heading: "Historical Replay" },
  { path: "/pipeline", heading: "Pipeline Monitor", shot: "06-pipeline.png" },
  { path: "/sources", heading: "Data Sources & Provenance" },
  { path: "/settings", heading: "Preferences & Design System" },
  { path: "/case-study", heading: "Making live flight telemetry trustworthy and inspectable.", shot: "09-case-study.png" },
];

const executablePath = findCachedChromium();
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

const consoleErrors = [];
const failedRequests = [];

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore third-party map tile network quirks if any
      if (!text.includes("basemaps.cartocdn.com")) {
        consoleErrors.push(text);
      }
    }
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 400 && res.url().startsWith(BASE_URL)) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  if (SHOT_DIR) fs.mkdirSync(SHOT_DIR, { recursive: true });

  const waitForOverviewReady = async () => {
    await page.getByRole("heading", { name: "Airspace Operations", level: 1 }).waitFor({ timeout: 15000 });
    await page.waitForFunction(
      () => {
        const text = document.body.innerText;
        return (
          !text.includes("Loading altitude bins") &&
          !text.includes("Polling OpenSky Network") &&
          !text.includes("Checking runtime components") &&
          /Observed Airborne Aircraft/i.test(text)
        );
      },
      { timeout: 25000 },
    );
    await page.waitForTimeout(1800);
  };

  for (const route of ROUTES) {
    await page.goto(`${BASE_URL}${route.path}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: route.heading, level: 1 }).waitFor({ timeout: 15000 });
    if (route.path === "/") {
      await waitForOverviewReady();
    } else {
      await page.waitForTimeout(route.shot ? 2500 : 1200);
    }

    if (route.path === "/airspace") {
      const mapCanvas = page.locator("canvas.maplibregl-canvas").first();
      await mapCanvas.waitFor({ state: "visible", timeout: 10000 });
      const box = await mapCanvas.boundingBox();
      assert.ok(box && box.width > 300 && box.height > 250, "Airspace MapLibre canvas collapsed");
      if (EXPECT_LIVE_AIRSPACE) {
        const airspaceText = await page.innerText("main");
        assert.match(airspaceText, /[1-9]\d*\s+SHOWN/i, "Airspace Explorer expected >0 shown aircraft");
      }
    }

    if (route.path === "/airports") {
      const mapCanvas = page.locator("canvas.maplibregl-canvas").first();
      await mapCanvas.waitFor({ state: "visible", timeout: 10000 });
      const box = await mapCanvas.boundingBox();
      assert.ok(box && box.width > 300 && box.height > 200, "Airports MapLibre canvas collapsed");
      const airportsText = await page.innerText("main");
      assert.match(airportsText, /15\s+shown/i, "Airport Intelligence expected 15 reference airports");
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    assert.equal(overflow, false, `Horizontal overflow detected on desktop ${route.path}`);

    if (SHOT_DIR && route.shot) {
      await page.screenshot({ path: path.join(SHOT_DIR, route.shot), fullPage: true });
    }
    console.log(`PASS desktop ${route.path}`);
  }

  // Test Dark Mode toggle + capture dark Overview
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
  await waitForOverviewReady();
  await page.getByRole("button", { name: /Switch to dark theme/i }).click();
  await page.waitForTimeout(2000);
  const activeTheme = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  assert.equal(activeTheme, "dark", "Theme toggle did not switch to dark mode");
  if (SHOT_DIR) {
    await page.screenshot({ path: path.join(SHOT_DIR, "07-overview-dark.png"), fullPage: true });
  }
  console.log("PASS dark mode toggle");

  // Verify Pipeline Monitor renders all stages (and live metrics when pipeline is expected running)
  await page.goto(`${BASE_URL}/pipeline`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Pipeline Monitor", level: 1 }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1800);
  const bodyText = await page.innerText("main");
  assert.match(bodyText, /OpenSky REST API/i, "Pipeline Monitor missing OpenSky stage");
  assert.match(bodyText, /Analytical Warehouse/i, "Pipeline Monitor missing Warehouse stage");
  if (EXPECT_LIVE_PIPELINE) {
    assert.match(bodyText, /end offset/i, "Pipeline Monitor missing live Kafka end offsets");
    assert.match(bodyText, /heartbeat/i, "Pipeline Monitor missing live Spark heartbeat");
  }
  console.log("PASS Pipeline Monitor assertions");

  // Mobile responsive overflow check (390x844) across all routes
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ROUTES) {
    await page.goto(`${BASE_URL}${route.path}`, { waitUntil: "domcontentloaded" });
    if (route.path === "/") {
      await waitForOverviewReady();
    } else {
      await page.getByRole("heading", { name: route.heading, level: 1 }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(1200);
    }
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    assert.equal(mobileOverflow, false, `Horizontal overflow detected on mobile ${route.path}`);
    if (SHOT_DIR && route.path === "/") {
      await page.screenshot({ path: path.join(SHOT_DIR, "08-overview-mobile.png"), fullPage: true });
    }
    console.log(`PASS mobile ${route.path}`);
  }

  assert.deepEqual(failedRequests, [], `Failed local HTTP requests: ${failedRequests.join(", ")}`);
  assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join(" | ")}`);
  console.log("ALL E2E SMOKE CHECKS PASSED!");
} finally {
  await browser.close();
}
