# AquaPulse — Water Quality & Aquaculture USB Telemetry Dashboard

A responsive web dashboard for aquaculture water quality monitoring that remains **idle and disconnected by default** and activates live telemetry **only when a USB serial device is connected** via the browser **Web Serial API**.

## Features

- **Strict USB Connection Gating**:
  - Zero fake/mock/simulated data when disconnected.
  - Displays `USB Disconnected — Insert & Connect USB Device`, `--` readouts, and a paused chart on load or immediately upon physical USB unplug (`disconnect` event).
- **Flexible Serial Line Parsing** (`src/utils/serialParser.js`):
  - JSON lines: `{"temp":28.4,"tds":340}`
  - Key-value lines: `temp:28.4,tds:340` or `TEMP=28.4;TDS=340`
  - Positional CSV: `28.4,340`
  - Safely ignores boot messages, partial fragments, or malformed lines.
- **Measured + Derived Water Metrics** (`src/utils/waterMetrics.js`):
  - **Measured**: Temperature (°C), TDS (ppm)
  - **Derived**: `calculateDerivedWaterMetrics(tempC, tdsPpm, calibration)` computes:
    - **Estimated Dissolved Oxygen (DO, mg/L)**: Benson & Krause freshwater temperature-dependent saturation model adjusted for TDS salinity reduction and configurable saturation/offset constants, clamped to `[0, 20] mg/L`.
    - **Estimated pH**: Configurable empirical relationship based on temperature compensation, TDS buffering slope, and manual calibration offset, clamped to `[0, 14]`.
- **Unified Dashboard UI**:
  - Top bar with USB status badge, baud rate selector (`115200` default), `Connect USB` / `Disconnect` button, and last-packet timestamp.
  - 4 side-by-side metric cards with `Normal` / `Caution` / `Alert` / `Idle` tags and clear `Measured · USB` vs `Estimated · Derived from Temp & TDS` labels.
  - Real-time multi-series trend chart (`src/components/trendChart.js`) with hover tooltips and series toggles.
  - Compact tabbed drawer for **Raw Serial Log**, live **Calibration & Constants**, and **USB & Hardware Setup**.

## Project Structure

```text
aquaculture-telemetry-dashboard/
├── index.html                              # Dashboard markup
├── styles/main.css                         # Responsive marine telemetry theme
├── src/
│   ├── app.js                              # Main UI & state controller
│   ├── components/trendChart.js            # Multi-series real-time Canvas chart
│   ├── services/serialService.js           # Web Serial API lifecycle & unplug handler
│   └── utils/
│       ├── serialParser.js                 # JSON / Key-Value / CSV line parser
│       └── waterMetrics.js                 # calculateDerivedWaterMetrics & thresholds
├── arduino/esp32_aquaculture_telemetry.ino # Sample ESP32 / Arduino sketch
├── tests/                                  # Node built-in unit tests
├── server.mjs                              # Local static HTTP server (localhost:5173)
└── package.json
```

## Quick Start

### 1. Run the Dashboard Locally
```bash
npm start
```
Then open **Google Chrome** or **Microsoft Edge** at:
```text
http://localhost:5173
```
*(You can also serve the folder with `npx serve` or `python -m http.server 5173`.)*

### 2. Browser Requirements (Web Serial API)
- **Supported browsers**: Google Chrome 89+, Microsoft Edge 89+, or Chromium-based desktop browsers.
- **Required origin**: `http://localhost` (or `127.0.0.1`) or `https://`. Opening `index.html` directly via `file://` disables `navigator.serial`.
- **Fallback**: If using Firefox, Safari, or a mobile browser without Web Serial, run a local Node `serialport` + WebSocket bridge or switch to desktop Chrome/Edge.

### 3. Testing with Arduino / ESP32
1. Flash `arduino/esp32_aquaculture_telemetry.ino` to your ESP32 or Arduino.
2. **Close** the Arduino IDE Serial Monitor (only one application can access the COM/ttyUSB port at a time).
3. Plug the board in via USB, click **Connect USB** in the dashboard, select your serial port (`115200 baud`), and watch live telemetry stream.
4. Unplug the USB cable to verify that the dashboard immediately transitions back to `USB Disconnected — Insert & Connect USB Device`, pauses the chart, and resets readouts to `--`.

## Running Tests
```bash
npm test
```
