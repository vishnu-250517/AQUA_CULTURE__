/**
 * Serial Telemetry Line Parser
 *
 * Parses line-delimited serial telemetry from Arduino / ESP32 devices.
 * Supported formats:
 *   - JSON:        {"temp":28.4,"tds":340}  (also temperature / tempC / tdsPpm)
 *   - Key-Value:   temp:28.4,tds:340  or  TEMP=28.4, TDS=340
 *   - Plain CSV:   28.4,340
 *
 * Malformed, empty, or partial lines are safely rejected without throwing.
 */

const TEMP_KEYS = ['temp', 'temperature', 'tempc', 'temp_c', 't'];
const TDS_KEYS = ['tds', 'tdsppm', 'tds_ppm', 'ec_tds'];

function toFiniteNumber(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function extractByAliases(obj, aliases) {
  const lowered = new Map();
  for (const [k, v] of Object.entries(obj)) {
    lowered.set(String(k).trim().toLowerCase(), v);
  }
  for (const alias of aliases) {
    if (lowered.has(alias)) {
      return toFiniteNumber(lowered.get(alias));
    }
  }
  return null;
}

/**
 * Attempts to parse a single serial line into `{ tempC, tdsPpm, format }`.
 * Returns `null` if the line is empty, malformed, or missing valid temp/tds values.
 *
 * @param {string} rawLine
 * @returns {{ tempC: number, tdsPpm: number, format: 'json' | 'kv' | 'csv' } | null}
 */
export function parseTelemetryLine(rawLine) {
  if (typeof rawLine !== 'string') return null;
  const line = rawLine.trim();
  if (!line) return null;

  // 1. JSON format: {"temp":28.4,"tds":340}
  if (line.startsWith('{') && line.endsWith('}')) {
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const tempC = extractByAliases(parsed, TEMP_KEYS);
        const tdsPpm = extractByAliases(parsed, TDS_KEYS);
        if (tempC !== null && tdsPpm !== null && isPlausibleReading(tempC, tdsPpm)) {
          return { tempC, tdsPpm, format: 'json' };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  // 2. Key-Value pairs: temp:28.4,tds:340 or temp=28.4;tds=340
  if (line.includes(':') || line.includes('=')) {
    const pairs = line.split(/[,;\s]+/).filter(Boolean);
    const kvMap = {};
    for (const pair of pairs) {
      const sepMatch = pair.match(/^([A-Za-z0-9_]+)\s*[:=]\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)$/);
      if (sepMatch) {
        kvMap[sepMatch[1].toLowerCase()] = Number(sepMatch[2]);
      }
    }
    const tempC = extractByAliases(kvMap, TEMP_KEYS);
    const tdsPpm = extractByAliases(kvMap, TDS_KEYS);
    if (tempC !== null && tdsPpm !== null && isPlausibleReading(tempC, tdsPpm)) {
      return { tempC, tdsPpm, format: 'kv' };
    }
    return null;
  }

  // 3. Plain positional CSV: 28.4,340
  const csvMatch = line.match(/^([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)$/);
  if (csvMatch) {
    const tempC = toFiniteNumber(csvMatch[1]);
    const tdsPpm = toFiniteNumber(csvMatch[2]);
    if (tempC !== null && tdsPpm !== null && isPlausibleReading(tempC, tdsPpm)) {
      return { tempC, tdsPpm, format: 'csv' };
    }
  }

  return null;
}

/**
 * Guard against obvious sensor garbage/partial numbers while allowing wide physical testing range.
 */
function isPlausibleReading(tempC, tdsPpm) {
  return tempC >= -10 && tempC <= 100 && tdsPpm >= 0 && tdsPpm <= 20000;
}
