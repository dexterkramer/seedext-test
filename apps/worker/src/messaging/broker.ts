import { connect, type Message } from 'amqplib';
import { eventType, extractionRequested, type ExtractionRequested } from '@seedext/db';

export async function openBroker(url: string, queue = 'seedext.extraction.start') {
  const address = new URL(url);
  address.searchParams.set('heartbeat', '5');
  const connection = await connect(address.href, { timeout: 3000 });
  const closed = new AbortController();
  const stop = () => closed.abort();
  connection.on('error', stop);
  connection.on('close', stop);
  const close = async () => {
    stop();
    await connection.close().catch(() => {
      /* The peer may already have disconnected. */
    });
  };
  try {
    const channel = await connection.createConfirmChannel();
    channel.on('error', stop);
    channel.on('close', stop);
    const exchange = queue + '.events';
    const dead = queue + '.dead';
    await channel.assertExchange(exchange, 'direct', { durable: true });
    await channel.assertQueue(dead, { durable: true });
    await channel.assertQueue(queue, {
      durable: true,
      deadLetterExchange: '',
      deadLetterRoutingKey: dead,
    });
    await channel.bindQueue(queue, exchange, eventType);
    await channel.prefetch(1);
    return { channel, queue, exchange, dead, closed: closed.signal, close };
  } catch {
    await close();
    throw new Error('Broker setup failed');
  }
}
export type Broker = Awaited<ReturnType<typeof openBroker>>;

export const initiationId = ({ runId, generation }: ExtractionRequested) =>
  'extraction:' + runId + ':' + generation;

export async function publish({ channel, exchange }: Broker, input: ExtractionRequested) {
  const event = extractionRequested.parse(input);
  const messageId = initiationId(event);
  // RabbitMQ returns mandatory unroutable messages before confirming them.
  let returned = false;
  const onReturn = (message: Message) => {
    if (message.properties.messageId === messageId) returned = true;
  };
  channel.on('return', onReturn);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Broker confirmation timeout')), 5000);
      timer.unref();
      channel.publish(
        exchange,
        eventType,
        Buffer.from(JSON.stringify(event)),
        {
          persistent: true,
          mandatory: true,
          messageId,
          correlationId: event.correlationId,
          type: eventType,
          contentType: 'application/json',
        },
        (error) => {
          clearTimeout(timer);
          if (error || returned) reject(new Error('Publication not confirmed'));
          else resolve();
        },
      );
    });
  } finally {
    channel.off('return', onReturn);
  }
}
