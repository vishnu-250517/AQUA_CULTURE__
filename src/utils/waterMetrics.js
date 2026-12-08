/**
 * Water Quality & Aquaculture Derived Metrics Module
 *
 * Computes estimated Dissolved Oxygen (DO, mg/L) and estimated pH from
 * measured Temperature (°C) and Total Dissolved Solids (TDS, ppm).
 *
 * All constants are exposed via DEFAULT_CALIBRATION so mini-project teams
 * can tune empirical coefficients against physical reference meters.
 */

export const DEFAULT_CALIBRATION = Object.freeze({
  // Dissolved Oxygen (DO) model constants
  // Fraction of theoretical saturation typically maintained in the target system (e.g., 0.95 = 95% saturation)
  doSaturationFraction: 0.95,
  // Salinity reduction multiplier per 1000 ppm TDS (approx. Setschenow-style correction)
  doTdsSalinitySlope: 0.0055,
  // Additive manual calibration offset in mg/L
  doOffsetMgL: 0.0,
  // Hard physical clamp bounds (mg/L)
  doMinMgL: 0.0,
  doMaxMgL: 20.0,

  // Estimated pH empirical model constants
  // Reference neutral baseline at 25 °C and reference TDS
  phBase: 7.25,
  phRefTempC: 25.0,
  phRefTdsPpm: 300.0,
  // Temperature slope: warmer water shifts dissociation & CO2 equilibrium slightly
  phTempCoeff: -0.012,
  // TDS / mineral buffering slope: higher dissolved carbonates/solids generally raise pH slightly
  phTdsCoeff: 0.0008,
  // Additive manual calibration offset (pH units)
  phOffset: 0.0,
  // Hard pH bounds
  phMin: 0.0,
  phMax: 14.0,
});

export const AQUACULTURE_THRESHOLDS = Object.freeze({
  temp: {
    label: 'Temperature',
    unit: '°C',
    normal: [22, 30],
    caution: [18, 33],
    targetText: 'Ideal: 22–30 °C',
  },
  tds: {
    label: 'TDS',
    unit: 'ppm',
    normal: [150, 500],
    caution: [80, 800],
    targetText: 'Ideal: 150–500 ppm',
  },
  ph: {
    label: 'Estimated pH',
    unit: 'pH',
    normal: [6.5, 8.5],
    caution: [6.0, 9.0],
    targetText: 'Ideal: 6.5–8.5 pH',
  },
  do: {
    label: 'Estimated DO',
    unit: 'mg/L',
    normal: [5.0, 14.0],
    caution: [3.5, 16.0],
    targetText: 'Ideal: ≥ 5.0 mg/L',
  },
});

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes freshwater Dissolved Oxygen saturation (mg/L) at 1 atm using
 * the Benson & Krause (1980/1984) empirical polynomial approximation.
 * Warmer water holds significantly less dissolved oxygen.
 *
 * @param {number} tempC - Water temperature in Celsius
 * @returns {number} Theoretical freshwater DO saturation in mg/L
 */
export function computeFreshwaterDoSaturation(tempC) {
  const safeTemp = clamp(tempC, -5, 60);
  const T = safeTemp + 273.15;
  const lnC =
    -139.34411 +
    1.575701e5 / T -
    6.642308e7 / (T * T) +
    1.2438e10 / (T * T * T) -
    8.621949e11 / (T * T * T * T);
  return Math.exp(lnC);
}

/**
 * Computes derived aquaculture water metrics (Estimated pH and Estimated DO)
 * from measured Temperature (°C) and TDS (ppm).
 *
 * @param {number} tempC - Measured temperature in °C
 * @param {number} tdsPpm - Measured Total Dissolved Solids in ppm
 * @param {Partial<typeof DEFAULT_CALIBRATION>} [calibration] - Optional calibration overrides
 * @returns {{
 *   tempC: number,
 *   tdsPpm: number,
 *   estimatedPh: number,
 *   estimatedDoMgL: number,
 *   theoreticalDoSaturationMgL: number
 * }}
 */
export function calculateDerivedWaterMetrics(tempC, tdsPpm, calibration = {}) {
  if (!Number.isFinite(tempC) || !Number.isFinite(tdsPpm)) {
    throw new TypeError('tempC and tdsPpm must be finite numbers');
  }

  const cfg = { ...DEFAULT_CALIBRATION, ...calibration };
  const safeTds = Math.max(0, tdsPpm);

  // 1. Dissolved Oxygen (DO) estimation
  // Start with temperature-dependent freshwater DO saturation, then reduce
  // proportionally as dissolved solids (salinity proxy) increase.
  const saturationMgL = computeFreshwaterDoSaturation(tempC);
  const salinityCorrection = clamp(1 - (safeTds / 1000) * cfg.doTdsSalinitySlope, 0.35, 1.0);
  const rawDo = saturationMgL * salinityCorrection * cfg.doSaturationFraction + cfg.doOffsetMgL;
  const estimatedDoMgL = Number(clamp(rawDo, cfg.doMinMgL, cfg.doMaxMgL).toFixed(2));

  // 2. Empirical pH estimation
  // Combines carbonate/TDS buffering shift and temperature compensation plus manual offset.
  const tempDelta = tempC - cfg.phRefTempC;
  const tdsDelta = safeTds - cfg.phRefTdsPpm;
  const rawPh =
    cfg.phBase +
    tempDelta * cfg.phTempCoeff +
    tdsDelta * cfg.phTdsCoeff +
    cfg.phOffset;
  const estimatedPh = Number(clamp(rawPh, cfg.phMin, cfg.phMax).toFixed(2));

  return {
    tempC: Number(tempC.toFixed(2)),
    tdsPpm: Number(safeTds.toFixed(1)),
    estimatedPh,
    estimatedDoMgL,
    theoreticalDoSaturationMgL: Number(saturationMgL.toFixed(2)),
  };
}

/**
 * Evaluates a single metric value against aquaculture safe-range thresholds.
 *
 * @param {'temp' | 'tds' | 'ph' | 'do'} metricKey
 * @param {number | null | undefined} value
 * @returns {{ level: 'idle' | 'normal' | 'caution' | 'alert', label: string }}
 */
export function evaluateMetricStatus(metricKey, value) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { level: 'idle', label: 'Idle' };
  }

  const spec = AQUACULTURE_THRESHOLDS[metricKey];
  if (!spec) {
    return { level: 'normal', label: 'Normal' };
  }

  const [nMin, nMax] = spec.normal;
  const [cMin, cMax] = spec.caution;

  if (value >= nMin && value <= nMax) {
    return { level: 'normal', label: 'Normal' };
  }
  if (value >= cMin && value <= cMax) {
    return { level: 'caution', label: 'Caution' };
  }
  return { level: 'alert', label: 'Alert' };
}
