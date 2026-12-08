/**
 * Web Serial API Service
 *
 * Manages real USB serial device discovery, stream decoding, line framing,
 * manual disconnect, and hardware USB unplug (`disconnect`) detection.
 *
 * Strictly event-driven from real serial hardware — never emits simulated data.
 */

export class WebSerialService {
  /**
   * @param {object} [options]
   * @param {Serial} [options.serialApi] - Injectable Web Serial interface (defaults to navigator.serial)
   * @param {(state: 'disconnected' | 'connecting' | 'connected', info?: object) => void} [options.onStateChange]
   * @param {(line: string) => void} [options.onLine]
   * @param {(err: Error) => void} [options.onError]
   */
  constructor(options = {}) {
    this.serialApi =
      options.serialApi ??
      (typeof navigator !== 'undefined' && 'serial' in navigator ? navigator.serial : null);

    this.onStateChange = options.onStateChange ?? (() => {});
    this.onLine = options.onLine ?? (() => {});
    this.onError = options.onError ?? (() => {});

    this.port = null;
    this.reader = null;
    this.readableStreamClosed = null;
    this.state = 'disconnected';
    this._isManualClose = false;
    this._isClosing = false;
    this._lineBuffer = '';
    this._boundHardwareDisconnect = this._handleHardwareDisconnect.bind(this);
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  isSupported() {
    return Boolean(this.serialApi && typeof this.serialApi.requestPort === 'function');
  }

  getState() {
    return this.state;
  }

  _setState(nextState, info = {}) {
    this.state = nextState;
    this.onStateChange(nextState, info);
  }

  /**
   * Prompts the user to select a USB serial port and starts reading line-delimited telemetry.
   * @param {number} [baudRate=115200]
   */
  async connect(baudRate = 115200) {
    if (!this.isSupported()) {
      throw new Error(
        'Web Serial API is unavailable in this browser/context. Use Chrome or Edge over localhost or HTTPS.'
      );
    }

    if (this.state === 'connected' || this.state === 'connecting') {
      return;
    }

    this._isManualClose = false;
    this._isClosing = false;
    this._lineBuffer = '';
    this._setState('connecting', { baudRate });

    let port;
    try {
      port = await this.serialApi.requestPort();
    } catch (err) {
      this._setState('disconnected', { reason: 'cancelled' });
      // User closing the browser port chooser is not an application failure
      if (err && (err.name === 'NotFoundError' || err.name === 'AbortError')) {
        return;
      }
      throw err;
    }

    try {
      await port.open({ baudRate });
      this.port = port;

      if (typeof this.serialApi.addEventListener === 'function') {
        this.serialApi.addEventListener('disconnect', this._boundHardwareDisconnect);
      }

      const portInfo = typeof port.getInfo === 'function' ? port.getInfo() : {};
      this._setState('connected', { baudRate, portInfo });

      // Start background read loop without blocking connect() caller
      this._readLoop(port).catch((err) => {
        if (!this._isManualClose) {
          this.onError(err instanceof Error ? err : new Error(String(err)));
        }
      });
    } catch (err) {
      this.port = null;
      this._setState('disconnected', { reason: 'open-failed' });
      throw err;
    }
  }

  async _readLoop(port) {
    if (!port.readable) {
      await this._cleanup('stream-unavailable');
      return;
    }

    const decoder = new TextDecoder();
    const reader = port.readable.getReader();
    this.reader = reader;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          const text = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
          this._processChunk(text);
        }
      }
      // Flush remaining decoder bytes on clean EOF
      const trailing = decoder.decode();
      if (trailing) {
        this._processChunk(trailing);
      }
      if (this._lineBuffer.trim()) {
        this.onLine(this._lineBuffer.trim());
        this._lineBuffer = '';
      }
    } catch (err) {
      if (!this._isManualClose) {
        const message = err instanceof Error ? err.message : String(err);
        this.onError(new Error(`Serial stream interrupted: ${message}`));
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore if already released
      }
      this.reader = null;

      if (!this._isManualClose && !this._isClosing && this.state !== 'disconnected') {
        await this._cleanup('device-lost');
      }
    }
  }

  _processChunk(text) {
    this._lineBuffer += text;
    const lines = this._lineBuffer.split(/\r?\n/);
    // Keep incomplete trailing fragment in buffer
    this._lineBuffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) {
        this.onLine(trimmed);
      }
    }
  }

  async _handleHardwareDisconnect(event) {
    if (this.port && event?.target && event.target !== this.port) {
      return;
    }
    await this._cleanup('usb-unplugged');
  }

  /**
   * Manually closes the active USB serial connection.
   */
  async disconnect() {
    if (this.state === 'disconnected' && !this.port) {
      return;
    }
    this._isManualClose = true;
    await this._cleanup('manual');
  }

  async _cleanup(reason) {
    if (this._isClosing) {
      return;
    }
    this._isClosing = true;

    if (this.serialApi && typeof this.serialApi.removeEventListener === 'function') {
      this.serialApi.removeEventListener('disconnect', this._boundHardwareDisconnect);
    }

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // Ignore stream cancel errors during unplug
      }
    }

    const activePort = this.port;
    this.port = null;
    this._lineBuffer = '';

    if (activePort && typeof activePort.close === 'function') {
      try {
        await activePort.close();
      } catch {
        // Port may already be closed after physical USB unplug
      }
    }

    this._isClosing = false;
    if (this.state !== 'disconnected') {
      this._setState('disconnected', { reason });
    }
  }
}
