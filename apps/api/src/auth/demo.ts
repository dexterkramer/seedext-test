import { demoUserId, type Viewer } from '@seedext/contracts';
import type { Database } from '@seedext/db';

// The demo selector is the only public directory. Never return account details here.
export function listDemoUsers(db: Database) {
  return db.user.findMany({
    select: { id: true, name: true },
    orderBy: [{ externalId: 'asc' }, { id: 'asc' }],
  });
}

export async function resolveViewer(db: Database, header: unknown): Promise<Viewer | null> {
  const id = demoUserId.safeParse(header);
  if (!id.success) return null;
  return db.user.findUnique({
    where: { id: id.data },
    select: { id: true, name: true, organizationId: true, role: true },
  });
}
