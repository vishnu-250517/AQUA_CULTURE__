/**
 * Real-Time Multi-Series Telemetry Trend Chart (Canvas 2D)
 *
 * Plots Temperature (°C), TDS (ppm), Estimated pH, and Estimated DO (mg/L)
 * simultaneously on a normalized 0–100% scale so metrics with different units
 * remain legible together, while hover tooltips display exact values.
 */

export const CHART_SERIES = [
  {
    key: 'tempC',
    label: 'Temp (°C)',
    unit: '°C',
    color: '#38bdf8',
    min: 10,
    max: 45,
    decimals: 1,
  },
  {
    key: 'tdsPpm',
    label: 'TDS (ppm)',
    unit: 'ppm',
    color: '#a78bfa',
    min: 0,
    max: 1200,
    decimals: 0,
  },
  {
    key: 'estimatedPh',
    label: 'Est. pH',
    unit: 'pH',
    color: '#34d399',
    min: 4,
    max: 11,
    decimals: 2,
  },
  {
    key: 'estimatedDoMgL',
    label: 'Est. DO (mg/L)',
    unit: 'mg/L',
    color: '#fbbf24',
    min: 0,
    max: 15,
    decimals: 2,
  },
];

export class TelemetryTrendChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [options]
   * @param {number} [options.maxPoints=90]
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.maxPoints = options.maxPoints ?? 90;
    this.points = [];
    this.paused = true;
    this.visibleSeries = new Set(CHART_SERIES.map((s) => s.key));
    this.hoverIndex = null;

    this._resizeObserver = new ResizeObserver(() => this.render());
    this._resizeObserver.observe(this.canvas);

    this._bindEvents();
    this.render();
  }

  _bindEvents() {
    this.canvas.addEventListener('mousemove', (e) => {
      if (this.points.length === 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const padLeft = 44;
      const padRight = 18;
      const plotW = Math.max(1, rect.width - padLeft - padRight);
      const ratio = Math.min(Math.max((x - padLeft) / plotW, 0), 1);
      const idx =
        this.points.length === 1 ? 0 : Math.round(ratio * (this.points.length - 1));
      if (idx !== this.hoverIndex) {
        this.hoverIndex = idx;
        this.render();
      }
    });

    this.canvas.addEventListener('mouseleave', () => {
      if (this.hoverIndex !== null) {
        this.hoverIndex = null;
        this.render();
      }
    });
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this.render();
  }

  toggleSeries(key) {
    if (this.visibleSeries.has(key)) {
      if (this.visibleSeries.size > 1) {
        this.visibleSeries.delete(key);
      }
    } else {
      this.visibleSeries.add(key);
    }
    this.render();
    return this.visibleSeries.has(key);
  }

  pushSample(sample) {
    if (this.paused) return;
    this.points.push(sample);
    if (this.points.length > this.maxPoints) {
      this.points.shift();
    }
    this.render();
  }

  clear() {
    this.points = [];
    this.hoverIndex = null;
    this.render();
  }

  destroy() {
    this._resizeObserver.disconnect();
  }

  _normalize(val, series) {
    const span = series.max - series.min || 1;
    return Math.min(Math.max((val - series.min) / span, 0), 1);
  }

  render() {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 640;
    const height = canvas.clientHeight || 260;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padTop = 18;
    const padRight = 18;
    const padBottom = 30;
    const padLeft = 44;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);

    // Gridlines (0%, 25%, 50%, 75%, 100% normalized bands)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const y = padTop + plotH * (1 - frac);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(frac * 100)}%`, padLeft - 8, y);
    }

    // Empty state
    if (this.points.length === 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        this.paused
          ? 'Waiting for USB serial connection — no live telemetry'
          : 'Connected — waiting for first valid temp & tds packet...',
        padLeft + plotW / 2,
        padTop + plotH / 2
      );
      ctx.restore();
      return;
    }

    const xForIndex = (idx) => {
      if (this.points.length === 1) return padLeft + plotW / 2;
      return padLeft + (idx / (this.points.length - 1)) * plotW;
    };

    // Draw series lines
    for (const series of CHART_SERIES) {
      if (!this.visibleSeries.has(series.key)) continue;

      ctx.strokeStyle = series.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();

      this.points.forEach((pt, idx) => {
        const x = xForIndex(idx);
        const norm = this._normalize(pt[series.key], series);
        const y = padTop + plotH * (1 - norm);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Draw latest point dot
      const lastPt = this.points[this.points.length - 1];
      const lastX = xForIndex(this.points.length - 1);
      const lastY = padTop + plotH * (1 - this._normalize(lastPt[series.key], series));
      ctx.fillStyle = series.color;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // X-axis timestamps (first, middle, last)
    ctx.fillStyle = '#64748b';
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'top';
    const labelIndices =
      this.points.length === 1
        ? [0]
        : this.points.length === 2
          ? [0, 1]
          : [0, Math.floor((this.points.length - 1) / 2), this.points.length - 1];

    labelIndices.forEach((idx, pos) => {
      const pt = this.points[idx];
      const x = xForIndex(idx);
      ctx.textAlign = pos === 0 ? 'left' : pos === labelIndices.length - 1 ? 'right' : 'center';
      ctx.fillText(pt.timeLabel, x, padTop + plotH + 8);
    });

    // Hover crosshair & tooltip
    if (this.hoverIndex !== null && this.points[this.hoverIndex]) {
      const pt = this.points[this.hoverIndex];
      const hx = xForIndex(this.hoverIndex);

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Highlight dots
      const activeLines = CHART_SERIES.filter((s) => this.visibleSeries.has(s.key));
      for (const s of activeLines) {
        const hy = padTop + plotH * (1 - this._normalize(pt[s.key], s));
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(hx, hy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Tooltip box
      const boxW = 164;
      const boxH = 26 + activeLines.length * 18;
      const boxX = hx + 12 + boxW > width - padRight ? hx - boxW - 12 : hx + 12;
      const boxY = padTop + 4;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(pt.timeLabel, boxX + 10, boxY + 8);

      activeLines.forEach((s, i) => {
        const rowY = boxY + 26 + i * 18;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(boxX + 14, rowY + 5, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.font = '11px system-ui, -apple-system, sans-serif';
        const valStr = Number(pt[s.key]).toFixed(s.decimals);
        ctx.fillText(`${s.label.split(' ')[0]}: ${valStr} ${s.unit}`, boxX + 24, rowY);
      });
    }

    ctx.restore();
  }
}
