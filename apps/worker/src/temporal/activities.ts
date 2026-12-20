import { Context } from '@temporalio/activity';

export async function probe(id: string) {
  return { id, attempt: Context.current().info.attempt };
}
