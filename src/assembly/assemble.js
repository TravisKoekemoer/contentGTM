import ffmpeg from 'fluent-ffmpeg';
import { mkdirSync } from 'fs';
import { join } from 'path';
import { paths } from '../utils/config.js';
import { log } from '../utils/logger.js';

mkdirSync(paths.finals, { recursive: true });

function getAudioDuration(audioPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(audioPath, (err, metadata) => {
      if (err) return reject(err);
      resolve(metadata.format.duration);
    });
  });
}

// Escape special characters for FFmpeg drawtext filter
function esc(str) {
  return str
    .replace(/\\/g, '\\\\')      // backslash first
    .replace(/'/g, '\u2019')      // curly apostrophe avoids quote collision
    .replace(/:/g, '\\:')         // colon is a filter separator
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

// Split text into lines of maxChars each — returns array of escaped strings.
// maxLines caps how many lines render (rest is truncated with ellipsis).
function wrapLines(text, maxChars = 28, maxLines = 3) {
  const words = text.split(' ');
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.slice(0, maxChars);
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1] + '...';
    return kept.map(esc);
  }
  return lines.map(esc);
}

const FONT = 'C\\:/Windows/Fonts/arialbd.ttf';

// With-box style — solid colored pill behind text (used for CTA)
function drawText(text, { fontSize, color, boxColor, boxPad, x, y, t0, t1 }) {
  const enable = `enable='between(t,${t0},${t1})'`;
  return (
    `drawtext=fontfile='${FONT}':text='${text}':fontsize=${fontSize}:fontcolor=${color}` +
    `:box=1:boxcolor=${boxColor}:boxborderw=${boxPad}` +
    `:x=${x}:y=${y}:${enable}`
  );
}

// No-box style — outlined text with thick stroke + drop shadow.
// This is how real TikTok captions look. More native, less "AI tool."
function drawOutlinedText(text, { fontSize, color, strokeColor, strokeW, shadowX, shadowY, x, y, t0, t1 }) {
  const enable = `enable='between(t,${t0},${t1})'`;
  return (
    `drawtext=fontfile='${FONT}':text='${text}':fontsize=${fontSize}:fontcolor=${color}` +
    `:borderw=${strokeW}:bordercolor=${strokeColor}` +
    `:shadowx=${shadowX}:shadowy=${shadowY}:shadowcolor=black@0.9` +
    `:x=${x}:y=${y}:${enable}`
  );
}

function buildTextOverlays(hook, body, timing, words) {
  // timing = [{start, duration}] for hook, each body point, then CTA
  // words  = optional Whisper word-level timestamps [{word, start, end}]
  const filters = [];
  const cx = '(w-text_w)/2';
  const LEAD = 0.15;

  const hookT = timing[0];
  const bodyT = timing.slice(1, 1 + body.length);
  const ctaT = timing[timing.length - 1];

  const fmt = (n) => Math.max(0, n).toFixed(2);

  // ── HOOK — outlined text, no box ────────────────────────────────────────
  const hookEnd = hookT.start + hookT.duration;
  const hookLines = wrapLines(hook, 22, 2);
  hookLines.forEach((line, i) => {
    filters.push(drawOutlinedText(line, {
      fontSize: 64, color: 'white',
      strokeColor: 'black', strokeW: 6,
      shadowX: 3, shadowY: 4,
      x: cx, y: `h*0.08+${i * 84}`,
      t0: '0', t1: fmt(hookEnd),
    }));
  });

  // ── BODY — static, centered, complete sentences (per boss feedback) ─────
  // Captions stay on screen as full readable sentences during their segment.
  // Vertically centered in the frame. No word-by-word, no chunking.
  // Reference: viral 1.1M-view post used static centered complete-sentence captions.
  const BODY_LINE_H = 88;
  body.forEach((point, i) => {
    const seg = bodyT[i];
    if (!seg) return;
    const lines = wrapLines(point, 26, 3);
    // Anchor the block so it's centered around y=h*0.55 regardless of line count
    const blockHeight = lines.length * BODY_LINE_H;
    const t0 = fmt(seg.start - LEAD);
    const t1 = fmt(seg.start + seg.duration);
    lines.forEach((line, li) => {
      filters.push(drawOutlinedText(line, {
        fontSize: 64, color: 'white',
        strokeColor: 'black', strokeW: 7,
        shadowX: 4, shadowY: 5,
        x: cx,
        y: `(h-${blockHeight})/2+${li * BODY_LINE_H}`,
        t0, t1,
      }));
    });
  });

  // ── CTA ─────────────────────────────────────────────────────────────────
  const ctaStart = fmt(ctaT.start - LEAD);
  const ctaEnd = fmt(ctaT.start + ctaT.duration);
  filters.push(drawText('Book now on TeachMe.to', {
    fontSize: 42, color: '#c4b5fd',
    boxColor: 'black@0.8', boxPad: 14,
    x: cx, y: 'h*0.83',
    t0: ctaStart, t1: ctaEnd,
  }));
  filters.push(drawText('link in bio \u2192', {
    fontSize: 34, color: 'white',
    boxColor: 'black@0.8', boxPad: 12,
    x: cx, y: 'h*0.90',
    t0: ctaStart, t1: ctaEnd,
  }));

  return filters;
}

export async function assembleVideo(script) {
  if (!script.backgroundVideo || !script.voiceover) {
    log.warn(`[${script.id}] Skipping — missing background video or voiceover`);
    return null;
  }

  const outputFile = join(paths.finals, `${script.id}.mp4`);
  const audioDuration = script.voiceover.totalDuration || await getAudioDuration(script.voiceover.path);
  const textFilters = buildTextOverlays(
    script.hook,
    script.body,
    script.voiceover.timing,
    script.voiceover.words,
  );

  const videoFilter = [
    `scale=1080:1920:force_original_aspect_ratio=increase`,
    `crop=1080:1920`,
    `setsar=1`,
    ...textFilters,
  ].join(',');

  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(script.backgroundVideo.path)
      .inputOptions(['-stream_loop', '-1'])
      .input(script.voiceover.path)
      .outputOptions([
        '-t', String(audioDuration),
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'libx264',
        '-profile:v', 'high',
        '-level', '4.0',
        '-preset', 'fast',
        '-crf', '23',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        '-pix_fmt', 'yuv420p',
      ])
      .videoFilters(videoFilter)
      .output(outputFile)
      .on('end', () => {
        log.info(`[${script.id}] Assembled: ${script.id}.mp4 (${audioDuration.toFixed(1)}s)`);
        resolve({ ...script, finalVideo: { path: outputFile, duration: audioDuration } });
      })
      .on('error', (err) => {
        log.error(`[${script.id}] Assembly failed: ${err.message}`);
        reject(err);
      })
      .run();
  });
}

export async function assembleAll(scripts) {
  log.info(`Assembling ${scripts.length} videos...`);
  const results = [];

  for (const script of scripts) {
    try {
      const result = await assembleVideo(script);
      if (result) results.push(result);
    } catch (err) {
      log.error(`[${script.id}] Assembly error: ${err.message}`);
    }
  }

  log.info(`Assembled ${results.length}/${scripts.length} videos`);
  return results;
}
