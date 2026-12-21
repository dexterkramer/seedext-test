import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { consolidate, type Candidate, type Chunk } from './core.js';

type Batch = { items: Candidate[]; repair?: number };
type Steps = {
  primary: (start: number) => Promise<Batch>;
  repair: (index: number) => Promise<Candidate[]>;
  retrieve: (group: Candidate[], index: number) => Promise<Chunk | null>;
  review: (group: Candidate[], context: Chunk) => Promise<Candidate[]>;
  groupLimit: number;
};

// A model can confirm one existing alternative, never introduce a new fact
// during adjudication. Keep all alternatives when the evidence is inconclusive.
export function confirmed(group: Candidate[], review: Candidate[]) {
  if (review.length !== 1) return;
  const [answer] = review;
  return group.find(
    (item) =>
      answer &&
      item.kind === answer.kind &&
      item.title === answer.title &&
      item.assigneeUserId === answer.assigneeUserId &&
      item.assigneeLabel === answer.assigneeLabel &&
      item.dueDate === answer.dueDate &&
      answer.segmentIds.some((id) => item.segmentIds.includes(id)),
  );
}

const state = Annotation.Root({
  items: Annotation<Candidate[]>(),
  cursor: Annotation<number>(),
  repair: Annotation<boolean>(),
  groups: Annotation<number[][]>(),
  discarded: Annotation<number[]>(),
  evidence: Annotation<Chunk | null>(),
});
type State = typeof state.State;
const groupAt = (s: State) => s.groups[s.cursor]!.map((i) => s.items[i]!);

// No checkpointer. Every invocation is local to one Activity attempt.
// Primary processes a batch through the next repeated schema failure.
// A repair advances the chunk cursor. Review advances the group cursor.
export async function orchestrate(steps: Steps, signal: AbortSignal) {
  const next = (s: State) => (s.cursor < s.groups.length ? 'retrieve' : END);
  const graph = new StateGraph(state)
    .addNode('primary', async (s) => {
      const batch = await steps.primary(s.cursor);
      return {
        items: [...s.items, ...batch.items],
        cursor: batch.repair ?? 0,
        repair: batch.repair !== undefined,
      };
    })
    .addNode('repairSchema', async (s) => ({
      items: [...s.items, ...(await steps.repair(s.cursor))],
      cursor: s.cursor + 1,
    }))
    .addNode('group', (s) => {
      const { items, conflicts } = consolidate(s.items);
      return { items, groups: conflicts.slice(0, steps.groupLimit), cursor: 0, discarded: [] };
    })
    .addNode('retrieve', async (s) => {
      const evidence = await steps.retrieve(groupAt(s), s.cursor);
      return { evidence, cursor: s.cursor + (evidence ? 0 : 1) };
    })
    .addNode('review', async (s) => {
      const group = groupAt(s);
      const winner = confirmed(group, await steps.review(group, s.evidence!));
      const remove = winner ? s.groups[s.cursor]!.filter((i) => s.items[i] !== winner) : [];
      return { discarded: [...s.discarded, ...remove], cursor: s.cursor + 1, evidence: null };
    })
    .addEdge(START, 'primary')
    .addConditionalEdges('primary', (s) => (s.repair ? 'repairSchema' : 'group'))
    .addEdge('repairSchema', 'primary')
    .addConditionalEdges('group', next)
    .addConditionalEdges('retrieve', (s) => (s.evidence ? 'review' : next(s)))
    .addConditionalEdges('review', next)
    .compile();
  const result = await graph.invoke({ items: [], cursor: 0 }, { signal, recursionLimit: 16 });
  return result.items.filter((_, i) => !result.discarded.includes(i));
}
