import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export interface GatewayMetrics {
  registry: Registry;
  wsConnectionsActive: Gauge<string>;
  wsRoomsActive: Gauge<string>;
  wsMessagesReceivedTotal: Counter<string>;
  wsMessagesBroadcastTotal: Counter<string>;
  wsRateLimitClosesTotal: Counter<string>;
  wsSlowConsumerClosesTotal: Counter<string>;
  persistQueueBytes: Gauge<string>;
  syncPropagationDurationSeconds: Histogram<string>;
}

export function createGatewayMetrics(registry = new Registry()): GatewayMetrics {
  collectDefaultMetrics({ register: registry });

  const wsConnectionsActive = new Gauge({
    name: 'collabdocs_gateway_ws_connections_active',
    help: 'Number of active authenticated WebSocket connections on this gateway node',
    registers: [registry],
  });

  const wsRoomsActive = new Gauge({
    name: 'collabdocs_gateway_rooms_active',
    help: 'Number of active document rooms loaded on this gateway node',
    registers: [registry],
  });

  const wsMessagesReceivedTotal = new Counter({
    name: 'collabdocs_gateway_ws_messages_received_total',
    help: 'Total binary WebSocket messages received by message type',
    labelNames: ['type'],
    registers: [registry],
  });

  const wsMessagesBroadcastTotal = new Counter({
    name: 'collabdocs_gateway_ws_messages_broadcast_total',
    help: 'Total Yjs sync update frames fanned out locally or published to PubSub',
    labelNames: ['channel'],
    registers: [registry],
  });

  const wsRateLimitClosesTotal = new Counter({
    name: 'collabdocs_gateway_rate_limit_closes_total',
    help: 'Total WebSocket connections closed for exceeding rate limits',
    registers: [registry],
  });

  const wsSlowConsumerClosesTotal = new Counter({
    name: 'collabdocs_gateway_slow_consumer_closes_total',
    help: 'Total WebSocket connections closed due to sustained slow-consumer backpressure',
    registers: [registry],
  });

  const persistQueueBytes = new Gauge({
    name: 'collabdocs_gateway_persist_queue_bytes',
    help: 'Total queued CRDT update bytes awaiting Postgres flush',
    registers: [registry],
  });

  const syncPropagationDurationSeconds = new Histogram({
    name: 'collabdocs_gateway_sync_propagation_duration_seconds',
    help: 'Duration to apply and fan out an incoming Yjs sync frame on the gateway',
    buckets: [0.00025, 0.0005, 0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25],
    registers: [registry],
  });

  return {
    registry,
    wsConnectionsActive,
    wsRoomsActive,
    wsMessagesReceivedTotal,
    wsMessagesBroadcastTotal,
    wsRateLimitClosesTotal,
    wsSlowConsumerClosesTotal,
    persistQueueBytes,
    syncPropagationDurationSeconds,
  };
}
