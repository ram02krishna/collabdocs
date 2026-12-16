import { type WsControlEvent } from './schemas.js';

export type Unsubscribe = () => void | Promise<void>;
export type PubSubHandler = (bytes: Uint8Array) => void;

export interface PubSub {
  publish(channel: string, bytes: Uint8Array): Promise<void>;
  subscribe(channel: string, handler: PubSubHandler): Promise<Unsubscribe>;
}

export class MemoryPubSub implements PubSub {
  private readonly channels = new Map<string, Set<PubSubHandler>>();

  async publish(channel: string, bytes: Uint8Array): Promise<void> {
    const handlers = this.channels.get(channel);
    if (!handlers || handlers.size === 0) {
      return;
    }
    const copy = new Uint8Array(bytes);
    for (const handler of [...handlers]) {
      handler(copy);
    }
  }

  async subscribe(channel: string, handler: PubSubHandler): Promise<Unsubscribe> {
    let handlers = this.channels.get(channel);
    if (!handlers) {
      handlers = new Set();
      this.channels.set(channel, handlers);
    }
    handlers.add(handler);

    return () => {
      const current = this.channels.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.channels.delete(channel);
      }
    };
  }
}

export function docChannel(docId: string): string {
  return `doc:${docId}`;
}

export function awarenessChannel(docId: string): string {
  return `aw:${docId}`;
}

export function controlChannel(docId: string): string {
  return `doc:${docId}:control`;
}

export async function publishControlEvent(
  pubsub: PubSub,
  event: WsControlEvent,
  nodeId = 'api',
): Promise<void> {
  const payload = JSON.stringify({ nodeId, event });
  await pubsub.publish(controlChannel(event.docId), new TextEncoder().encode(payload));
}
