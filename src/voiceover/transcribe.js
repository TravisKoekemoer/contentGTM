import { readFileSync } from 'fs';
import { basename } from 'path';
import { env } from '../utils/config.js';
import { log } from '../utils/logger.js';

// Uses the same OpenAI key as script generation. Returns { text, words: [{word, start, end}] }.
export async function transcribeAudio(audioPath) {
  const fileBuffer = readFileSync(audioPath);
  const filename = basename(audioPath);
  const blob = new Blob([fileBuffer], { type: 'audio/mpeg' });

  const formData = new FormData();
  formData.append('file', blob, filename);
  formData.append('model', 'whisper-1');
  formData.append('response_format', 'verbose_json');
  formData.append('timestamp_granularities[]', 'word');

  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: formData,
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Whisper API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  return {
    text: data.text,
    words: (data.words || []).map((w) => ({
      word: w.word,
      start: w.start,
      end: w.end,
    })),
  };
}

export async function transcribeIfEnabled(audioPath) {
  try {
    const result = await transcribeAudio(audioPath);
    log.info(`[transcribe] ${result.words.length} words timestamped for ${basename(audioPath)}`);
    return result;
  } catch (err) {
    log.warn(`[transcribe] Failed, falling back to estimated timing: ${err.message}`);
    return null;
  }
}
