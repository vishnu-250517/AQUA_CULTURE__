/**
 * AquaPulse Dashboard Main Application Controller
 *
 * Strictly gates telemetry updates to an active USB serial connection.
 * When disconnected or unplugged, readouts reset to "--" and charting pauses.
 */

import { WebSerialService } from './services/serialService.js';
import { parseTelemetryLine } from './utils/serialParser.js';
import {
  DEFAULT_CALIBRATION,
  calculateDerivedWaterMetrics,
  evaluateMetricStatus,
} from './utils/waterMetrics.js';
import { CHART_SERIES, TelemetryTrendChart } from './components/trendChart.js';

const STORAGE_KEY = 'aquapulse_calibration_v1';
const MAX_LOG_LINES = 180;

const dom = {
  usbStatusBadge: document.getElementById('usbStatusBadge'),
  usbStatusText: document.getElementById('usbStatusText'),
  baudRateSelect: document.getElementById('baudRateSelect'),
  connectBtn: document.getElementById('connectBtn'),
  lastPacketTime: document.getElementById('lastPacketTime'),

  serialBanner: document.getElementById('serialBanner'),
  serialBannerTitle: document.getElementById('serialBannerTitle'),
  serialBannerBody: document.getElementById('serialBannerBody'),
  dismissBannerBtn: document.getElementById('dismissBannerBtn'),

  tempValue: document.getElementById('tempValue'),
  tempStatus: document.getElementById('tempStatus'),
  tempSubnote: document.getElementById('tempSubnote'),

  tdsValue: document.getElementById('tdsValue'),
  tdsStatus: document.getElementById('tdsStatus'),
  tdsSubnote: document.getElementById('tdsSubnote'),

  phValue: document.getElementById('phValue'),
  phStatus: document.getElementById('phStatus'),
  phSubnote: document.getElementById('phSubnote'),

  doValue: document.getElementById('doValue'),
  doStatus: document.getElementById('doStatus'),
  doSubnote: document.getElementById('doSubnote'),

  chartStateBadge: document.getElementById('chartStateBadge'),
  chartLegend: document.getElementById('chartLegend'),
  clearChartBtn: document.getElementById('clearChartBtn'),
  trendCanvas: document.getElementById('trendCanvas'),

  tabButtons: document.querySelectorAll('.tab-btn'),
  tabPanes: document.querySelectorAll('.tab-pane'),
  toggleDrawerBtn: document.getElementById('toggleDrawerBtn'),
  drawerBody: document.getElementById('drawerBody'),

  packetCounterBadge: document.getElementById('packetCounterBadge'),
  autoScrollLog: document.getElementById('autoScrollLog'),
  clearLogBtn: document.getElementById('clearLogBtn'),
  serialLogOutput: document.getElementById('serialLogOutput'),

  calibrationForm: document.getElementById('calibrationForm'),
  resetCalibrationBtn: document.getElementById('resetCalibrationBtn'),
};

const appState = {
  connectionState: 'disconnected',
  packetCount: 0,
  lastMeasuredReading: null, // { tempC, tdsPpm } only while USB is connected
  calibration: loadCalibration(),
  logEntries: ['[SYSTEM] Idle. Waiting for USB serial device connection...'],
};

const chart = new TelemetryTrendChart(dom.trendCanvas, { maxPoints: 90 });

const serialService = new WebSerialService({
  onStateChange: handleConnectionStateChange,
  onLine: handleSerialLine,
  onError: handleSerialError,
});

function loadCalibration() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CALIBRATION };
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULT_CALIBRATION };
    for (const key of Object.keys(DEFAULT_CALIBRATION)) {
      if (typeof parsed[key] === 'number' && Number.isFinite(parsed[key])) {
        merged[key] = parsed[key];
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_CALIBRATION };
  }
}

function saveCalibration(cal) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cal));
  } catch {
    // Ignore storage quota / private mode issues
  }
}

function formatClock(date) {
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function appendLog(tag, message) {
  const stamp = formatClock(new Date());
  appState.logEntries.push(`[${stamp}] [${tag}] ${message}`);
  if (appState.logEntries.length > MAX_LOG_LINES) {
    appState.logEntries.splice(0, appState.logEntries.length - MAX_LOG_LINES);
  }
  dom.serialLogOutput.textContent = appState.logEntries.join('\n');
  if (dom.autoScrollLog.checked) {
    dom.serialLogOutput.scrollTop = dom.serialLogOutput.scrollHeight;
  }
}

function showBanner(type, title, bodyHtml) {
  dom.serialBanner.classList.remove('hidden', 'banner-warning', 'banner-error');
  dom.serialBanner.classList.add(type === 'error' ? 'banner-error' : 'banner-warning');
  dom.serialBannerTitle.textContent = title;
  dom.serialBannerBody.innerHTML = bodyHtml;
}

function applyStatusPill(el, status) {
  el.className = `range-pill range-${status.level}`;
  el.textContent = status.label;
}

function resetReadoutsToWaiting() {
  appState.lastMeasuredReading = null;

  dom.tempValue.textContent = '--';
  dom.tdsValue.textContent = '--';
  dom.phValue.textContent = '--';
  dom.doValue.textContent = '--';

  dom.tempSubnote.textContent = 'Waiting for USB';
  dom.tdsSubnote.textContent = 'Waiting for USB';
  dom.phSubnote.textContent = formatOffsetNote(appState.calibration.phOffset);
  dom.doSubnote.textContent = 'Sat: -- mg/L';

  dom.lastPacketTime.textContent = '--';

  applyStatusPill(dom.tempStatus, evaluateMetricStatus('temp', null));
  applyStatusPill(dom.tdsStatus, evaluateMetricStatus('tds', null));
  applyStatusPill(dom.phStatus, evaluateMetricStatus('ph', null));
  applyStatusPill(dom.doStatus, evaluateMetricStatus('do', null));
}

function formatOffsetNote(offset) {
  const sign = offset >= 0 ? '+' : '';
  return `Offset: ${sign}${offset.toFixed(2)}`;
}

function renderMetricsFromReading(tempC, tdsPpm, formatTag) {
  const derived = calculateDerivedWaterMetrics(tempC, tdsPpm, appState.calibration);

  dom.tempValue.textContent = derived.tempC.toFixed(1);
  dom.tdsValue.textContent = Math.round(derived.tdsPpm).toString();
  dom.phValue.textContent = derived.estimatedPh.toFixed(2);
  dom.doValue.textContent = derived.estimatedDoMgL.toFixed(2);

  dom.tempSubnote.textContent = formatTag ? `Format: ${formatTag.toUpperCase()}` : 'Live USB';
  dom.tdsSubnote.textContent = 'Live USB';
  dom.phSubnote.textContent = formatOffsetNote(appState.calibration.phOffset);
  dom.doSubnote.textContent = `Sat: ${derived.theoreticalDoSaturationMgL.toFixed(2)} mg/L`;

  applyStatusPill(dom.tempStatus, evaluateMetricStatus('temp', derived.tempC));
  applyStatusPill(dom.tdsStatus, evaluateMetricStatus('tds', derived.tdsPpm));
  applyStatusPill(dom.phStatus, evaluateMetricStatus('ph', derived.estimatedPh));
  applyStatusPill(dom.doStatus, evaluateMetricStatus('do', derived.estimatedDoMgL));

  return derived;
}

function handleConnectionStateChange(nextState, info = {}) {
  appState.connectionState = nextState;
  dom.usbStatusBadge.classList.remove(
    'status-disconnected',
    'status-connecting',
    'status-connected'
  );

  if (nextState === 'connecting') {
    dom.usbStatusBadge.classList.add('status-connecting');
    dom.usbStatusText.textContent = 'Connecting USB Serial Port...';
    dom.connectBtn.disabled = true;
    dom.baudRateSelect.disabled = true;
    chart.setPaused(true);
    return;
  }

  if (nextState === 'connected') {
    dom.usbStatusBadge.classList.add('status-connected');
    dom.usbStatusText.textContent = `USB Connected (${info.baudRate ?? dom.baudRateSelect.value} baud)`;
    dom.connectBtn.disabled = false;
    dom.connectBtn.textContent = 'Disconnect';
    dom.connectBtn.classList.remove('btn-primary');
    dom.connectBtn.classList.add('btn-danger');
    dom.baudRateSelect.disabled = true;

    dom.chartStateBadge.textContent = 'Live (USB Connected)';
    dom.chartStateBadge.classList.remove('paused');
    dom.chartStateBadge.classList.add('live');
    chart.setPaused(false);

    appendLog('SYSTEM', `USB serial connected at ${info.baudRate ?? dom.baudRateSelect.value} baud.`);
    return;
  }

  // Disconnected (initial, manual, or USB physically unplugged)
  dom.usbStatusBadge.classList.add('status-disconnected');
  dom.usbStatusText.textContent = 'USB Disconnected — Insert & Connect USB Device';
  dom.connectBtn.disabled = false;
  dom.connectBtn.textContent = 'Connect USB';
  dom.connectBtn.classList.remove('btn-danger');
  dom.connectBtn.classList.add('btn-primary');
  dom.baudRateSelect.disabled = false;

  dom.chartStateBadge.textContent = 'Paused (USB Disconnected)';
  dom.chartStateBadge.classList.remove('live');
  dom.chartStateBadge.classList.add('paused');
  chart.setPaused(true);

  resetReadoutsToWaiting();

  if (info.reason === 'usb-unplugged' || info.reason === 'device-lost') {
    appendLog('SYSTEM', 'USB device unplugged/lost. Telemetry halted and readouts reset to "--".');
  } else if (info.reason === 'manual') {
    appendLog('SYSTEM', 'USB serial disconnected by user. Readouts reset to "--".');
  }
}

function handleSerialLine(line) {
  if (appState.connectionState !== 'connected') {
    return;
  }

  const parsed = parseTelemetryLine(line);
  if (!parsed) {
    appendLog('RAW/IGNORED', line);
    return;
  }

  appState.packetCount += 1;
  dom.packetCounterBadge.textContent = String(appState.packetCount);

  const now = new Date();
  const timeLabel = formatClock(now);
  dom.lastPacketTime.textContent = timeLabel;

  appState.lastMeasuredReading = {
    tempC: parsed.tempC,
    tdsPpm: parsed.tdsPpm,
    format: parsed.format,
  };

  const derived = renderMetricsFromReading(parsed.tempC, parsed.tdsPpm, parsed.format);

  chart.pushSample({
    timeLabel,
    tempC: derived.tempC,
    tdsPpm: derived.tdsPpm,
    estimatedPh: derived.estimatedPh,
    estimatedDoMgL: derived.estimatedDoMgL,
  });

  appendLog(
    'RX',
    `${line}  ->  T=${derived.tempC}°C, TDS=${derived.tdsPpm}ppm, pH≈${derived.estimatedPh}, DO≈${derived.estimatedDoMgL}mg/L`
  );
}

function handleSerialError(err) {
  appendLog('ERROR', err.message);
  showBanner(
    'error',
    'Serial Connection Error',
    `<span>${escapeHtml(err.message)}</span>`
  );
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function initChartLegend() {
  dom.chartLegend.innerHTML = '';
  for (const series of CHART_SERIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'legend-btn';
    btn.innerHTML = `<span class="legend-swatch" style="background:${series.color}"></span><span>${series.label}</span>`;
    btn.addEventListener('click', () => {
      const active = chart.toggleSeries(series.key);
      btn.classList.toggle('muted', !active);
    });
    dom.chartLegend.appendChild(btn);
  }
}

function syncCalibrationInputs() {
  const inputs = dom.calibrationForm.querySelectorAll('input[name]');
  inputs.forEach((input) => {
    const key = input.name;
    if (key in appState.calibration) {
      input.value = String(appState.calibration[key]);
    }
  });
}

function initEventListeners() {
  dom.connectBtn.addEventListener('click', async () => {
    if (serialService.getState() === 'connected') {
      await serialService.disconnect();
      return;
    }

    if (!serialService.isSupported()) {
      showBanner(
        'warning',
        'Web Serial API Unavailable',
        'Open this page in <strong>Chrome</strong> or <strong>Edge</strong> on <code>http://localhost</code> or <code>https://</code> to access USB serial ports directly.'
      );
      return;
    }

    const baudRate = Number(dom.baudRateSelect.value) || 115200;
    try {
      await serialService.connect(baudRate);
    } catch (err) {
      handleSerialError(err instanceof Error ? err : new Error(String(err)));
    }
  });

  dom.dismissBannerBtn.addEventListener('click', () => {
    dom.serialBanner.classList.add('hidden');
  });

  dom.clearChartBtn.addEventListener('click', () => {
    chart.clear();
  });

  dom.clearLogBtn.addEventListener('click', () => {
    appState.logEntries = [];
    dom.serialLogOutput.textContent = '';
  });

  // Drawer tabs
  dom.tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      dom.tabButtons.forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', String(isActive));
      });
      dom.tabPanes.forEach((pane) => {
        pane.classList.toggle('active', pane.id === `tab-${target}`);
      });
    });
  });

  dom.toggleDrawerBtn.addEventListener('click', () => {
    const isCollapsed = dom.drawerBody.classList.toggle('hidden');
    dom.toggleDrawerBtn.textContent = isCollapsed ? 'Expand' : 'Collapse';
    dom.toggleDrawerBtn.setAttribute('aria-expanded', String(!isCollapsed));
  });

  // Live calibration updates
  dom.calibrationForm.addEventListener('input', (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || !input.name) return;
    const num = Number(input.value);
    if (!Number.isFinite(num)) return;

    appState.calibration[input.name] = num;
    saveCalibration(appState.calibration);

    if (appState.connectionState === 'connected' && appState.lastMeasuredReading) {
      renderMetricsFromReading(
        appState.lastMeasuredReading.tempC,
        appState.lastMeasuredReading.tdsPpm,
        appState.lastMeasuredReading.format
      );
    } else {
      dom.phSubnote.textContent = formatOffsetNote(appState.calibration.phOffset);
    }
  });

  dom.resetCalibrationBtn.addEventListener('click', () => {
    appState.calibration = { ...DEFAULT_CALIBRATION };
    saveCalibration(appState.calibration);
    syncCalibrationInputs();
    if (appState.connectionState === 'connected' && appState.lastMeasuredReading) {
      renderMetricsFromReading(
        appState.lastMeasuredReading.tempC,
        appState.lastMeasuredReading.tdsPpm,
        appState.lastMeasuredReading.format
      );
    } else {
      dom.phSubnote.textContent = formatOffsetNote(appState.calibration.phOffset);
    }
    appendLog('CALIBRATION', 'Reset derived pH & DO constants to defaults.');
  });
}

function bootstrap() {
  initChartLegend();
  syncCalibrationInputs();
  initEventListeners();
  resetReadoutsToWaiting();

  if (!WebSerialService.isSupported()) {
    dom.serialBanner.classList.remove('hidden');
    appendLog(
      'WARN',
      'navigator.serial not detected. Use Chrome/Edge over localhost or HTTPS for direct USB serial.'
    );
  }
}

bootstrap();
