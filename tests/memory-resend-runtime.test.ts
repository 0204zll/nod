import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Agent } from '../src/ports/agent.ts';
import type { RuntimeContext } from '../src/ports/agent.ts';
import type { MemoryBrief } from '../src/ports/memory-recall.ts';
import { createAgentRuntime } from '../src/runtime/index.ts';
import { forgetSentMemory } from '../src/runtime/prompt.ts';
import { fakeComputer, fakeWorkspace } from './runtime-fixtures.ts';

type Message = MemoryBrief['messages'][number];
const message = (id: string) => ({
  id,
  role: 'user',
  text: `owner said ${id}`,
  at: '2026-01-01T00:00:00Z',
  shortened: false,
});
const brief = (ids: string[]): MemoryBrief => ({
  mode: 'recall',
  facts: [],
  messages: ids.map(message),
  searches: [],
});

function parse(text: string): unknown {
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
}

function memory(text: string) {
  const request = parse(text) as { memoryForThisRequest?: string };
  if (typeof request.memoryForThisRequest !== 'string') return undefined;
  return parse(request.memoryForThisRequest) as {
    messages: Array<{ id: string }>;
    alreadyInConversation?: number;
  };
}

const ids = (text: string) => memory(text)?.messages.map((item) => item.id);

async function harness(t: test.TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'nod-resend-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const state = {
    resumed: false,
    compact: false,
    compactDuring: false,
    fail: false,
    prompts: [] as string[],
    brief: brief([]),
  };
  const agent: Agent = {
    async open(options) {
      return {
        resumed: state.resumed,
        compactContext: state.compact,
        abort() {},
        dispose() {},
        async prompt(text) {
          state.prompts.push(text);
          if (state.fail) throw new Error('model unavailable');
          if (state.compactDuring)
            options.onEvent({
              type: 'provider_usage',
              usage: {
                id: randomUUID(),
                provider: 'fixture',
                category: 'agent',
                operation: 'compaction',
                model: 'fixture',
                turnId: options.turnId,
                status: 'succeeded',
                durationMs: 1,
              },
            });
          options.onEvent({ type: 'final', text: 'ok' });
        },
      };
    },
    dispose() {},
  };
  const runtime = createAgentRuntime({
    agent,
    computer: fakeComputer(),
    workspace: fakeWorkspace(),
    prepareMemory: async () => state.brief,
  });
  t.after(() => runtime.dispose());
  const sessionId = `s${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const turn = async (
    next: {
      ids: string[];
      messages?: Message[];
      resumed?: boolean;
      compact?: boolean;
      compactDuring?: boolean;
      fail?: boolean;
    },
    extra: Partial<RuntimeContext> = {},
    session = sessionId,
  ) => {
    state.brief = next.messages ? { ...brief([]), messages: next.messages } : brief(next.ids);
    state.resumed = next.resumed ?? true;
    state.compact = next.compact ?? false;
    state.compactDuring = next.compactDuring ?? false;
    state.fail = next.fail ?? false;
    await runtime.runTurn({
      ...({} as RuntimeContext),
      threadId: `t-${session}`,
      sessionId: session,
      turnId: randomUUID(),
      prompt: 'what did I say?',
      history: [],
      attachments: [],
      memory: '',
      workspacePath: directory,
      signal: new AbortController().signal,
      emit: async () => {},
      reply: async () => {},
      delta: () => {},
      ...extra,
    });
    return state.prompts.at(-1)!;
  };
  return { turn, sessionId };
}

test('a resumed conversation gets only evidence it has not seen', async (t) => {
  const { turn } = await harness(t);
  assert.deepEqual(ids(await turn({ ids: ['a', 'b'], resumed: false })), ['a', 'b']);
  const second = await turn({ ids: ['a', 'b', 'c'] });
  assert.deepEqual(ids(second), ['c']);
  assert.equal(memory(second)?.alreadyInConversation, 2);
});

test('a compact turn resets the record, so the next normal turn sends everything', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a', 'b'], resumed: false });
  await turn({ ids: ['a', 'b', 'c'] });
  const compact = await turn({ ids: ['a', 'b', 'c'], compact: true });
  assert.deepEqual(ids(compact), ['a', 'b', 'c']);
  assert.equal(memory(compact)?.alreadyInConversation, undefined);
  assert.deepEqual(ids(await turn({ ids: ['a', 'b', 'c'] })), ['a', 'b', 'c']);
});

test('a lost record, as after a restart, sends everything again', async (t) => {
  const { turn, sessionId } = await harness(t);
  await turn({ ids: ['a', 'b'], resumed: false });
  forgetSentMemory(sessionId);
  assert.deepEqual(ids(await turn({ ids: ['a', 'b'] })), ['a', 'b']);
});

test('sessions do not share what they have seen', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a'], resumed: false });
  assert.deepEqual(ids(await turn({ ids: ['a'] }, {}, 'other-session')), ['a']);
});

test('a compaction during a turn makes the next turn send everything again', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a', 'b'], resumed: false });
  assert.deepEqual(ids(await turn({ ids: ['a', 'b', 'c'], compactDuring: true })), ['c']);
  const after = await turn({ ids: ['a', 'b', 'c'] });
  assert.deepEqual(ids(after), ['a', 'b', 'c']);
  assert.equal(memory(after)?.alreadyInConversation, undefined);
  assert.deepEqual(ids(await turn({ ids: ['a', 'b', 'c', 'd'] })), ['d']);
});

test('scheduled turns always carry the full evidence', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a', 'b'], resumed: false });
  const first = await turn({ ids: ['a', 'b'] }, { scheduleCache: 'short' });
  const second = await turn({ ids: ['a', 'b'] }, { scheduleCache: 'short' });
  assert.deepEqual(ids(first), ['a', 'b']);
  assert.deepEqual(ids(second), ['a', 'b']);
  assert.equal(memory(second)?.alreadyInConversation, undefined);
});

test('proactive turns always carry the full evidence', async (t) => {
  const { turn } = await harness(t);
  const proactivity = {
    instructions: 'Fixture observer.',
    issues: [],
    sources: [],
    read: async () => ({}),
    update: async () => ({}),
  };
  await turn({ ids: ['a', 'b'], resumed: false }, { background: true, proactivity });
  const next = await turn({ ids: ['a', 'b'] }, { background: true, proactivity });
  assert.deepEqual(ids(next), ['a', 'b']);
  assert.equal(memory(next)?.alreadyInConversation, undefined);
});

test('a normal turn after a scheduled turn gets the full evidence', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a'], resumed: false });
  await turn({ ids: ['a', 'b'] }, { scheduleCache: 'short' });
  assert.deepEqual(ids(await turn({ ids: ['a', 'b', 'c'] })), ['a', 'b', 'c']);
});

test('a normal turn after a proactive turn gets the full evidence', async (t) => {
  const { turn } = await harness(t);
  const proactivity = {
    instructions: 'Fixture observer.',
    issues: [],
    sources: [],
    read: async () => ({}),
    update: async () => ({}),
  };
  await turn({ ids: ['a'], resumed: false });
  await turn({ ids: ['a', 'b'] }, { background: true, proactivity });
  assert.deepEqual(ids(await turn({ ids: ['a', 'b', 'c'] })), ['a', 'b', 'c']);
});

test('automatic turns always carry the full evidence', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a', 'b'], resumed: false });
  const automatic = await turn({ ids: ['a', 'b'] }, { automatic: true });
  assert.deepEqual(ids(automatic), ['a', 'b']);
  assert.equal(memory(automatic)?.alreadyInConversation, undefined);
  assert.deepEqual(ids(await turn({ ids: ['a', 'b'] })), ['a', 'b']);
});

test('a turn that fails before finishing does not mark its evidence as seen', async (t) => {
  const { turn } = await harness(t);
  await turn({ ids: ['a', 'b'], resumed: false });
  await assert.rejects(turn({ ids: ['a', 'b', 'c'], fail: true }));
  assert.deepEqual(ids(await turn({ ids: ['a', 'b', 'c'] })), ['a', 'b', 'c']);
});

test('the omitted count survives the final budget when the block is nearly full', async (t) => {
  const { turn } = await harness(t);
  const budget = 32_000;
  const wide = (id: string): Message => ({ ...message(id), text: 'x'.repeat(500) });
  const name = (index: number) => `m${String(index).padStart(3, '0')}`;
  const shortLength = (items: Message[]) =>
    JSON.stringify({
      mode: 'recall',
      shortened: true,
      facts: [],
      messages: items.map((item) => ({ ...item, text: item.text.slice(0, 400), shortened: true })),
      searches: [],
    }).length;
  const items: Message[] = [];
  while (shortLength([...items, wide(name(items.length))]) <= budget)
    items.push(wide(name(items.length)));
  if (budget - shortLength(items) < 10) items.pop();
  const last = items.at(-1)!;
  last.id += 'p'.repeat(budget - shortLength(items) - 10);
  const everything = [message('a'), ...items];
  await turn({ ids: [], messages: [message('a')], resumed: false });
  const second = await turn({ ids: [], messages: everything });
  assert.equal(memory(second)?.alreadyInConversation, 1);
  assert.deepEqual(ids(await turn({ ids: [], messages: everything })), [last.id]);
});
