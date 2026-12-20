import { eventType, type Database, type ExtractionRequested } from '@seedext/db';

// A single dispatcher deliberately allows re-publication after a crash between
// confirmation and the final update. No database transaction spans AMQP I/O.
export async function dispatchNext(
  db: Database,
  send: (event: ExtractionRequested) => Promise<void>,
) {
  const pending = { eventType, publishedAt: null };
  const row = await db.outboxMessage.findFirst({
    where: pending,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, runId: true, generation: true, correlationId: true },
  });
  if (!row) return false;
  const { id, ...event } = row;
  const where = { id, ...pending };
  const attempt = await db.outboxMessage.updateMany({
    where,
    data: { attempts: { increment: 1 } },
  });
  if (!attempt.count) return false;
  await send(event);
  await db.outboxMessage.updateMany({ where, data: { publishedAt: new Date() } });
  return true;
}
