import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSerialService } from '../src/services/serialService.js';

function createMockSerial(chunks, { autoClose = true } = {}) {
  const listeners = new Map();
  let closed = false;

  const encoder = new TextEncoder();
  let controllerRef = null;

  const readable = new ReadableStream({
    start(controller) {
      controllerRef = controller;
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      if (autoClose) {
        controller.close();
      }
    },
  });

  const port = {
    readable,
    getInfo: () => ({ usbVendorId: 0x10c4, usbProductId: 0xea60 }),
    open: async () => {},
    close: async () => {
      closed = true;
    },
  };

  const serialApi = {
    requestPort: async () => port,
    addEventListener: (type, fn) => {
      listeners.set(type, fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners.get(type) === fn) {
        listeners.delete(type);
      }
    },
    triggerDisconnect: async () => {
      const fn = listeners.get('disconnect');
      if (fn) await fn({ target: port });
    },
    isPortClosed: () => closed,
    closeStream: () => controllerRef?.close(),
  };

  return { serialApi, port };
}

test('WebSerialService stays disconnected when requestPort is cancelled', async () => {
  const states = [];
  const fakeSerial = {
    requestPort: async () => {
      const err = new Error('No port chosen');
      err.name = 'NotFoundError';
      throw err;
    },
  };

  const service = new WebSerialService({
    serialApi: fakeSerial,
    onStateChange: (s) => states.push(s),
  });

  await service.connect(115200);
  assert.equal(service.getState(), 'disconnected');
  assert.deepEqual(states, ['connecting', 'disconnected']);
});

test('WebSerialService splits chunked serial streams into lines and handles USB unplug', async () => {
  const lines = [];
  const states = [];
  const { serialApi } = createMockSerial(['{"temp":28.4,', '"tds":340}\r\ntemp:29.0,tds:355\n'], {
    autoClose: false,
  });

  const service = new WebSerialService({
    serialApi,
    onStateChange: (s, info) => states.push({ s, reason: info?.reason }),
    onLine: (line) => lines.push(line),
  });

  await service.connect(115200);
  await new Promise((r) => setTimeout(r, 25));

  assert.deepEqual(lines, ['{"temp":28.4,"tds":340}', 'temp:29.0,tds:355']);
  assert.equal(service.getState(), 'connected');

  // Simulate physical USB unplug
  await serialApi.triggerDisconnect();
  assert.equal(service.getState(), 'disconnected');
  assert.equal(serialApi.isPortClosed(), true);
  assert.equal(states[states.length - 1].reason, 'usb-unplugged');
});
