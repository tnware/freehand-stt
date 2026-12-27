// Pure illustration timeline; this does not perform native recording or insertion.
// Live words are typed as they are recognized and never rewritten. Punctuation
// after the newest word waits for the next word, or for Stop.
export function demoTiming(realtime) {
  const recordingMS = realtime ? 2400 : 1600;
  const processingMS = realtime ? 150 : 650;
  const insertionMS = realtime ? 180 : 500;
  return { recordingMS, processingMS, insertionMS,
    cycleMS: recordingMS + processingMS + insertionMS + 1200 };
}

export function demoFrame(sentences, realtime, elapsed) {
  const { recordingMS, processingMS, insertionMS, cycleMS } = demoTiming(realtime);
  const sentenceIndex = Math.min(sentences.length - 1, Math.floor(elapsed / cycleMS));
  const localMS = elapsed - sentenceIndex * cycleMS;
  const sentence = sentences[sentenceIndex];
  const insertionStart = recordingMS + processingMS;
  const phase = realtime
    ? sentenceIndex < sentences.length - 1 || localMS < recordingMS
      ? 'recording' : localMS < insertionStart ? 'processing' : 'done'
    : localMS < recordingMS ? 'recording' : localMS < insertionStart
      ? 'processing' : localMS < insertionStart + insertionMS ? 'inserting' : 'done';
  const length = Math.max(0, Math.min(sentence.length, Math.floor((localMS - insertionStart) / insertionMS * sentence.length)));
  const words = sentence.split(' ');
  const count = Math.min(words.length, Math.floor(Math.max(0, localMS - 200) / (recordingMS - 450) * words.length));
  const heard = words.slice(0, count).join(' ');
  const typed = phase === 'done' ? sentence : heard.replace(/[.,!?]+$/, '');
  const earlier = sentences.slice(0, sentenceIndex);
  // The sentence before a pause keeps its closing punctuation back as well.
  if (realtime && !typed && earlier.length) earlier.push(earlier.pop().replace(/[.,!?]+$/, ''));
  return {
    phase,
    text: [...earlier, realtime ? typed : sentence.slice(0, length)].filter(Boolean).join('\n\n'),
    preview: heard || 'Listening…',
    status: { recording: realtime ? 'Recording · Typing as you speak' : 'Recording',
      processing: realtime ? 'Finalizing' : 'Transcribing', inserting: 'Inserting text', done: 'Text inserted' }[phase],
  };
}
