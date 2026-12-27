import test from 'node:test';
import assert from 'node:assert/strict';
import { demoFrame, demoTiming } from '../src/lib/dictation-demo.mjs';
const sentences = ['First completed phrase.', 'Second completed phrase.'];

test('live words reach the document while recording continues', () => {
  const during = demoFrame(sentences, true, 1200);
  assert.equal(during.phase, 'recording');
  assert.ok(during.text.length > 0 && during.text.length < sentences[0].length);
  assert.ok(sentences[0].startsWith(during.text));
});
test('live typing only ever adds text', () => {
  const duration = demoTiming(true).cycleMS * sentences.length + 1800;
  let previous = '';
  for (let elapsed = 0; elapsed < duration; elapsed += 20) {
    const { text } = demoFrame(sentences, true, elapsed);
    assert.ok(text.startsWith(previous), `${previous} -> ${text}`);
    previous = text;
  }
  assert.equal(previous, sentences.join('\n\n'));
});
test('closing punctuation waits until recording stops', () => {
  const { cycleMS } = demoTiming(true);
  const last = cycleMS * (sentences.length - 1);
  assert.equal(demoFrame(sentences, true, last + 2399).text, sentences.join('\n\n').slice(0, -1));
  assert.equal(demoFrame(sentences, true, last + 2400).phase, 'processing');
  assert.equal(demoFrame(sentences, true, last + 2550).text, sentences.join('\n\n'));
});
test('completed mode waits for Stop and processing before insertion', () => {
  assert.equal(demoFrame(sentences, false, 1600).text, '');
  assert.equal(demoFrame(sentences, false, 2249).text, '');
  assert.equal(demoFrame(sentences, false, 2500).phase, 'inserting');
  assert.equal(demoFrame(sentences, false, 2750).text, sentences[0]);
});
test('reduced-motion final frame is complete and replay starts clean', () => {
  for (const realtime of [false, true]) {
    const duration = demoTiming(realtime).cycleMS * sentences.length + 1800;
    assert.equal(demoFrame(sentences, realtime, duration - 1).text, sentences.join('\n\n'));
    assert.equal(demoFrame(sentences, realtime, duration - 1).phase, 'done');
    assert.equal(demoFrame(sentences, realtime, 0).text, '');
  }
});
