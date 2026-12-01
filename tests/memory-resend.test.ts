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
  const first = unsentMemory('s1', brief(['a', 'b']), false);
  assert.deepEqual(
    first.messages.map((m) => m.id),
    ['a', 'b'],
  );
  const second = unsentMemory('s1', brief(['a', 'b', 'c']), true);
  assert.deepEqual(
    second.messages.map((m) => m.id),
    ['c'],
  );
  assert.equal(second.alreadyInConversation, 2);
  assert.equal(second.searches.length, 1);
});

test('a fresh session resends everything and sessions do not share state', () => {
  unsentMemory('s2', brief(['a']), false);
  assert.deepEqual(
    unsentMemory('s3', brief(['a']), true).messages.map((m) => m.id),
    ['a'],
  );
  assert.deepEqual(
    unsentMemory('s2', brief(['a']), false).messages.map((m) => m.id),
    ['a'],
  );
});

test('items cut by the prompt budget are sent on a later turn', () => {
  const ids = Array.from({ length: 150 }, (_, i) => `m${i}`);
  const all = ids.map((id) => ({ ...message(id), text: 'x'.repeat(1000) }));
  const first = unsentMemory('s4', { ...brief([]), messages: all }, false);
  assert.ok(first.messages.length > 0 && first.messages.length < ids.length);
  const sent = new Set(first.messages.map((m) => m.id));
  const second = unsentMemory('s4', { ...brief([]), messages: all }, true);
  assert.ok(second.messages.length > 0);
  assert.ok(second.messages.every((m) => !sent.has(m.id)));
});

test('forgetting a session, as after compaction, sends everything again', () => {
  unsentMemory('s5', brief(['a', 'b']), false);
  forgetSentMemory('s5');
  assert.deepEqual(
    unsentMemory('s5', brief(['a', 'b']), true).messages.map((m) => m.id),
    ['a', 'b'],
  );
});
