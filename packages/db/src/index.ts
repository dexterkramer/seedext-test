import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

export function database(url: string) {
  const adapter = new PrismaPg({
    connectionString: url,
    connectionTimeoutMillis: 1500,
    query_timeout: 2500,
    statement_timeout: 2000,
  });
  return new PrismaClient({ adapter, errorFormat: 'minimal' });
}
export type Database = ReturnType<typeof database>;
export { type Meeting, Prisma } from './generated/client.js';
export * from './outbox.js';
export * from './budget.js';
export * from './meeting.js';
export * from './search.js';
