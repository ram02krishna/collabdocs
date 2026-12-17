/* global __ENV, __VU */
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';

const connectLatency = new Trend('collabdocs_ws_connect_ms');
const framesSent = new Counter('collabdocs_ws_frames_sent');

export const options = {
  stages: [
    { duration: '15s', target: 50 },
    { duration: '45s', target: 150 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    collabdocs_ws_connect_ms: ['p(95)<500'],
  },
};

const WS_BASE = __ENV.WS_PUBLIC_URL || 'ws://localhost:8080/ws';
const DOC_IDS = (__ENV.DOC_IDS || '').split(',').filter(Boolean);
const TICKETS = (__ENV.WS_TICKETS || '').split(',').filter(Boolean);

export default function () {
  if (DOC_IDS.length === 0 || TICKETS.length === 0) {
    sleep(1);
    return;
  }

  const idx = (__VU - 1) % DOC_IDS.length;
  const docId = DOC_IDS[idx];
  const ticket = TICKETS[idx % TICKETS.length];
  const url = `${WS_BASE}?doc=${encodeURIComponent(docId)}&ticket=${encodeURIComponent(ticket)}`;

  const start = Date.now();
  const res = ws.connect(url, {}, function (socket) {
    socket.on('open', function () {
      connectLatency.add(Date.now() - start);
      socket.setInterval(function () {
        // SyncStep1 probe frame: msgType=0 (SYNC), syncType=0 (SyncStep1), empty state vector [0]
        const syncStep1Empty = new Uint8Array([0, 0, 1, 0]);
        socket.sendBinary(syncStep1Empty.buffer);
        framesSent.add(1);
      }, 1000);

      socket.setTimeout(function () {
        socket.close();
      }, 10000);
    });
  });

  check(res, {
    'websocket upgraded (101)': (r) => r && r.status === 101,
  });
}
