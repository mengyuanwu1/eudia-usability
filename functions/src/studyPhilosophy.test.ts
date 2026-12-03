import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_PHILOSOPHY_TURNS, parsePhilosophyMessages,
  validateCompletedPhilosophySession, validatePhilosophyTurnRequest,
} from './studyPhilosophy';

function conversation(turns: number) {
  const messages: { role: 'assistant' | 'user'; content: string }[] = [
    { role: 'assistant', content: 'What matters to you here?' },
  ];
  for (let i = 0; i < turns; i += 1) {
    messages.push({ role: 'user', content: `Participant reply ${i + 1}` });
    messages.push({ role: 'assistant', content: `Eudia reply ${i + 1}` });
  }
  return messages;
}

test('a completed conversation can continue beyond three turns, through the twelfth', () => {
  for (const turns of [3, 4, MAX_PHILOSOPHY_TURNS]) {
    assert.doesNotThrow(() => validateCompletedPhilosophySession(conversation(turns)));
  }
  assert.throws(() => validateCompletedPhilosophySession(conversation(2)));
  assert.throws(() => validateCompletedPhilosophySession(conversation(MAX_PHILOSOPHY_TURNS + 1)));
});

test('the API accepts the twelfth participant reply and stops after the twelfth Eudia reply', () => {
  const beforeReply = [...conversation(MAX_PHILOSOPHY_TURNS - 1),
    { role: 'user', content: 'One more thought' }];
  assert.doesNotThrow(() => validatePhilosophyTurnRequest(parsePhilosophyMessages(beforeReply)));
  assert.throws(() => validatePhilosophyTurnRequest(parsePhilosophyMessages(conversation(MAX_PHILOSOPHY_TURNS))));
});

test('the transcript cannot skip, repeat, or finish on a participant message', () => {
  assert.throws(() => parsePhilosophyMessages([
    { role: 'user', content: 'A reply without an opener' },
  ]));
  assert.throws(() => parsePhilosophyMessages([
    { role: 'assistant', content: 'First' },
    { role: 'assistant', content: 'Second' },
  ]));
  assert.throws(() => validateCompletedPhilosophySession([
    ...conversation(3), { role: 'user', content: 'Unanswered' },
  ]));
});
