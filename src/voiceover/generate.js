import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import ffmpeg from 'fluent-ffmpeg';
import { env, paths } from '../utils/config.js';
import { log } from '../utils/logger.js';
import { transcribeIfEnabled } from './transcribe.js';

mkdirSync(paths.voiceovers, { recursive: true });

async function synthesize(text, outputPath) {
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${env.ELEVENLABS_VOICE_ID}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': env.ELEVENLABS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.7,         // higher = more consistent, fewer weird inflections
          similarity_boost: 0.8,
          style: 0.1,             // lower = less "creative" pronunciation, fewer mispronunciations
          use_speaker_boost: true,
        },
      }),
    }
  );

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`ElevenLabs API error ${response.status}: ${err}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(outputPath, buffer);
}

function getDuration(audioPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(audioPath, (err, metadata) => {
      if (err) return reject(err);
      resolve(metadata.format.duration);
    });
  });
}

// Build full spoken script including a natural CTA line at the end
function buildSpokenScript(script) {
  const cta = script.cta || 'Book your first lesson on Teach Me dot T O. Link in bio. Stop waiting.';
  // Prefer the model's fullScript if it already includes a CTA; otherwise stitch
  if (script.fullScript && /teach\s*me\s*dot\s*t\s*o/i.test(script.fullScript)) {
    return script.fullScript;
  }
  return [script.hook, ...script.body, cta].join(' ');
}

// Return timing [{start, duration}] per segment based on character-weighted split
function computeSegmentTiming(segments, totalDuration) {
  const counts = segments.map(s => s.replace(/\s+/g, '').length);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const timing = [];
  let t = 0;
  for (let i = 0; i < segments.length; i++) {
    const duration = (counts[i] / total) * totalDuration;
    timing.push({ start: t, duration });
    t += duration;
  }
  return timing;
}

export async function generateVoiceovers(scripts) {
  log.info(`Generating voiceovers for ${scripts.length} scripts...`);
  const results = [];

  for (const script of scripts) {
    const outputPath = join(paths.voiceovers, `${script.id}_vo.mp3`);
    const spoken = buildSpokenScript(script);

    try {
      await synthesize(spoken, outputPath);
      const totalDuration = await getDuration(outputPath);

      // Segments for text overlay timing: [hook, ...body, cta]
      const ctaSeg = script.cta || 'Book your first lesson on Teach Me dot T O.';
      const segments = [script.hook, ...script.body, ctaSeg];
      const timing = computeSegmentTiming(segments, totalDuration);

      // Word-level timestamps via Whisper — used for CapCut-style captions.
      // Falls back to estimated timing if Whisper is unavailable.
      const transcript = await transcribeIfEnabled(outputPath);

      log.info(`[${script.id}] Voiceover saved: ${script.id}_vo.mp3 (${totalDuration.toFixed(1)}s)`);
      results.push({
        ...script,
        voiceover: {
          path: outputPath,
          timing,
          totalDuration,
          words: transcript?.words || null,
        },
      });
    } catch (err) {
      log.error(`[${script.id}] Voiceover failed: ${err.message}`);
      results.push({ ...script, voiceover: null });
    }

    await new Promise((r) => setTimeout(r, 300));
  }

  log.info(`Generated ${results.filter((r) => r.voiceover).length}/${scripts.length} voiceovers`);
  return results;
}
