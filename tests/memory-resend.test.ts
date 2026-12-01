import assert from 'node:assert/strict';
import test from 'node:test';
import type { MemoryBrief } from '../src/ports/memory-recall.ts';
import { forgetSentMemory, unsentMemory } from '../src/runtime/prompt.ts';

const message = (id: string) => ({
  id,
  role: 'user',
  text: `text ${id}`,
  at: '2026-01-01T00:00:00Z',
  shortened: false,
});
const brief = (ids: string[]): MemoryBrief => ({
  mode: 'recall',
  facts: [],
  messages: ids.map(message),
  searches: [{ query: 'q', totalMatches: ids.length, complete: true, nextCursor: null }],
});

test('a resumed session gets only memory it has not seen', () => {
  const first = unsentMemory('s1', brief(['a', 'b']), 'record');
  assert.deepEqual(
    first.messages.map((m) => m.id),
    ['a', 'b'],
  );
  const second = unsentMemory('s1', brief(['a', 'b', 'c']), 'reuse');
  assert.deepEqual(
    second.messages.map((m) => m.id),
    ['c'],
  );
  assert.equal(second.alreadyInConversation, 2);
  assert.equal(second.searches.length, 1);
});

test('a fresh session resends everything and sessions do not share state', () => {
  unsentMemory('s2', brief(['a']), 'record');
  assert.deepEqual(
    unsentMemory('s3', brief(['a']), 'reuse').messages.map((m) => m.id),
    ['a'],
  );
  assert.deepEqual(
    unsentMemory('s2', brief(['a']), 'record').messages.map((m) => m.id),
    ['a'],
  );
});

test('items cut by the prompt budget are sent on a later turn', () => {
  const ids = Array.from({ length: 150 }, (_, i) => `m${i}`);
  const all = ids.map((id) => ({ ...message(id), text: 'x'.repeat(1000) }));
  const first = unsentMemory('s4', { ...brief([]), messages: all }, 'record');
  assert.ok(first.messages.length > 0 && first.messages.length < ids.length);
  const sent = new Set(first.messages.map((m) => m.id));
  const second = unsentMemory('s4', { ...brief([]), messages: all }, 'reuse');
  assert.ok(second.messages.length > 0);
  assert.ok(second.messages.every((m) => !sent.has(m.id)));
});

test('forgetting a session, as after compaction, sends everything again', () => {
  unsentMemory('s5', brief(['a', 'b']), 'record');
  forgetSentMemory('s5');
  assert.deepEqual(
    unsentMemory('s5', brief(['a', 'b']), 'reuse').messages.map((m) => m.id),
    ['a', 'b'],
  );
});

test('a skip turn sends the full block and clears the record', () => {
  unsentMemory('s6', brief(['a', 'b']), 'record');
  assert.deepEqual(
    unsentMemory('s6', brief(['a', 'b']), 'skip').messages.map((m) => m.id),
    ['a', 'b'],
  );
  assert.deepEqual(
    unsentMemory('s6', brief(['a', 'b']), 'reuse').messages.map((m) => m.id),
    ['a', 'b'],
  );
});

test('the oldest session record is evicted past the cap', () => {
  unsentMemory('cap-first', brief(['a']), 'record');
  for (let index = 0; index < 256; index++) unsentMemory(`cap-${index}`, brief(['a']), 'record');
  assert.deepEqual(
    unsentMemory('cap-first', brief(['a']), 'reuse').messages.map((m) => m.id),
    ['a'],
  );
  assert.deepEqual(
    unsentMemory('cap-255', brief(['a']), 'reuse').messages.map((m) => m.id),
    [],
  );
});
