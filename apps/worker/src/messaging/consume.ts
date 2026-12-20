import { setTimeout as delay } from 'node:timers/promises';
import type { ConsumeMessage } from 'amqplib';
import {
  eventType,
  extractionRequested,
  type Database,
  type ExtractionRequested,
} from '@seedext/db';
import { initiationId, type Broker } from './broker.js';

// The starter must confirm acceptance idempotently for the supplied ID.
// A timeout does not prove that the external initiation failed.
export type Starter = (
  id: string,
  event: ExtractionRequested,
  signal: AbortSignal,
) => Promise<void>;

function decode(message: ConsumeMessage) {
  const { properties, content } = message;
  if (
    content.length > 512 ||
    properties.type !== eventType ||
    properties.contentType !== 'application/json'
  )
    return null;
  try {
    const event = extractionRequested.parse(JSON.parse(content.toString('utf8')));
    if (
      properties.correlationId !== event.correlationId ||
      properties.messageId !== initiationId(event)
    )
      return null;
    return event;
  } catch {
    return null;
  }
}

async function initiate(
  db: Database,
  event: ExtractionRequested,
  start: Starter,
  closed: AbortSignal,
) {
  const row = await db.outboxMessage.findFirst({
    where: { ...event, eventType, run: { generation: event.generation } },
    select: { id: true },
  });
  if (!row) return false;
  const signal = AbortSignal.any([closed, AbortSignal.timeout(5000)]);
  signal.throwIfAborted();
  await Promise.race([
    start(initiationId(event), event, signal),
    new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(new Error('Initiation interrupted')), {
        once: true,
      }),
    ),
  ]);
  return true;
}

export async function consume(broker: Broker, db: Database, start: Starter) {
  const { channel, queue, closed } = broker;
  async function handle(message: ConsumeMessage) {
    const event = decode(message);
    if (event) {
      // Keep the delivery unacknowledged throughout three bounded starter attempts.
      for (const backoff of [0, 100, 300]) {
        if (backoff) await delay(backoff, undefined, { signal: closed });
        if (closed.aborted) return;
        let accepted;
        try {
          accepted = await initiate(db, event, start, closed);
        } catch {
          continue;
        }
        if (!accepted) break;
        if (!closed.aborted) channel.ack(message);
        return;
      }
    }
    if (!closed.aborted) channel.nack(message, false, false);
  }
  return channel.consume(
    queue,
    (message) => {
      if (!message) {
        void broker.close();
        return;
      }
      // Closing the connection requeues any unsettled delivery.
      void handle(message).catch(() => broker.close());
    },
    { noAck: false },
  );
}
