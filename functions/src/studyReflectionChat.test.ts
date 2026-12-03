import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completedReflectionChat, parseReflectionChatMessages, reflectionChatEvents,
  reflectionChatPrefix, reflectionChatPromptEvents,
} from './studyReflectionChat';
import { parseReflectionActiveDraft, validateActiveReflection } from './studyState';

test('chat context uses saved calendar titles and signed affect changes', () => {
  const events = reflectionChatEvents({
    a: { affectDuring: 2, arousalDuring: 5, alignment: 4,
      affectNow: 4, arousalNow: 3, meaningNote: 'A difficult step mattered.' },
    b: { affectDuring: 3, arousalDuring: 3, alignment: 3,
      affectNow: 3, arousalNow: 3 },
    c: { affectDuring: 1, arousalDuring: 2 },
  }, [
    { id: 'a', title: 'Saved appointment' },
    { id: 'b', title: 'Quiet time' },
    { id: 'c', title: 'Incomplete rating' },
  ]);
  assert.equal(events.length, 2);
  assert.equal(events[0].eventTitle, 'Saved appointment');
  assert.deepEqual(reflectionChatPromptEvents(events).map((event) =>
    [event.valenceChange, event.arousalChange]), [[2, -2], [0, 0]]);
});

test('conversation permits a pending participant reply and rejects fabricated order', () => {
  const opener = { role: 'assistant', content: 'How do you see that change?' };
  const answer = { role: 'user', content: 'It felt meaningful.' };
  const response = { role: 'assistant', content: 'What part mattered most?' };
  const pending = parseReflectionChatMessages([opener, answer]);
  const completed = parseReflectionChatMessages([opener, answer, response]);
  assert.equal(completedReflectionChat(pending), false);
  assert.equal(completedReflectionChat(completed), true);
  assert.equal(reflectionChatPrefix(pending, completed), true);
  assert.throws(() => parseReflectionChatMessages([answer, opener]));
  assert.throws(() => parseReflectionChatMessages([
    ...completed, answer, response, answer, response, answer,
  ]));
});

test('saved chat phase requires complete ratings and a completed session requires an exchange', () => {
  const ids = new Set(['a', 'b', 'c']);
  const rating = { affectDuring: 2, arousalDuring: 3, alignment: 4,
    affectNow: 3, arousalNow: 2 };
  const eventReflections = { a: rating, b: rating, c: rating };
  const draft = parseReflectionActiveDraft({ day: '2026-12-01', phase: 'chat',
    eventReflections, messages: [] }, ids);
  assert.equal(draft.phase, 'chat');
  assert.throws(() => parseReflectionActiveDraft({ day: '2026-12-01', phase: 'chat',
    eventReflections: { a: rating, b: rating, c: { affectDuring: 2, arousalDuring: 3 } },
    messages: [] }, ids));
  const events = [...ids].map((eventId) => ({ eventId, ...rating }));
  assert.throws(() => validateActiveReflection({ events, chatStatus: 'completed',
    messages: [{ role: 'assistant', content: 'One question?' }] }, ids));
  validateActiveReflection({ events, chatStatus: 'unavailable', messages: [] }, ids);
  validateActiveReflection({ events, chatStatus: 'completed', messages: [
    { role: 'assistant', content: 'One question?' },
    { role: 'user', content: 'My answer.' },
    { role: 'assistant', content: 'One more question?' },
  ] }, ids);
});
