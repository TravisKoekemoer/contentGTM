import ffmpeg from 'fluent-ffmpeg';
import { mkdirSync, existsSync, copyFileSync, renameSync, unlinkSync, writeFileSync } from 'fs';
import { join } from 'path';
import { paths } from '../utils/config.js';
import { log } from '../utils/logger.js';
import { renderTextOverlayPNG } from './text-overlay.js';
import { sanitizeText } from '../utils/text-sanitize.js';

const LOGO_PATH = join(paths.root, 'brand', 'logo-white.png');

// ── Low-level FFmpeg helpers ─────────────────────────────────────────────

function runFFmpeg(input, vfString, output) {
  const tempDir = join(paths.root, 'output', 'slideshows', '_tmp');
  mkdirSync(tempDir, { recursive: true });
  const filterFile = join(tempDir, `filter_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.txt`);
  writeFileSync(filterFile, vfString, 'utf8');

  return new Promise((resolve, reject) => {
    ffmpeg(input)
      .outputOptions(['-filter_script:v', filterFile, '-frames:v', '1', '-q:v', '2'])
      .output(output)
      .on('end', () => { try { unlinkSync(filterFile); } catch {} resolve(output); })
      .on('error', (err) => { try { unlinkSync(filterFile); } catch {} reject(err); })
      .run();
  });
}

// Composite a transparent PNG onto a base image
function compositeOverlay(baseImage, overlayImage, output) {
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(baseImage)
      .input(overlayImage)
      .complexFilter(['[0:v][1:v]overlay=0:0[out]'])
      .outputOptions(['-map', '[out]', '-frames:v', '1', '-q:v', '2'])
      .output(output)
      .on('end', () => resolve(output))
      .on('error', reject)
      .run();
  });
}

// Add the TeachMe.to logo bar (bottom of frame) to a slide
function runLogoOverlay(input, output) {
  if (!existsSync(LOGO_PATH)) {
    copyFileSync(input, output);
    return Promise.resolve(output);
  }
  const tempDir = join(paths.root, 'output', 'slideshows', '_tmp');
  mkdirSync(tempDir, { recursive: true });
  const filterFile = join(tempDir, `overlay_${Date.now()}.txt`);

  // Bar sits at bottom of 1350-tall carousel frame
  const BAR_Y = 1140;
  const BAR_H = 210;
  const filterGraph = [
    `[0:v]drawbox=x=0:y=${BAR_Y}:w=iw:h=${BAR_H}:color=#0B1B32:t=fill[bg]`,
    '[1:v]scale=500:-1[logo]',
    `[bg][logo]overlay=(W-w)/2:(${BAR_Y}+(${BAR_H}-h)/2)[out]`,
  ].join(';');
  writeFileSync(filterFile, filterGraph, 'utf8');

  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(input)
      .input(LOGO_PATH)
      .outputOptions(['-filter_complex_script', filterFile, '-map', '[out]', '-frames:v', '1', '-q:v', '2'])
      .output(output)
      .on('end', () => { try { unlinkSync(filterFile); } catch {} resolve(output); })
      .on('error', (err) => { try { unlinkSync(filterFile); } catch {} reject(err); })
      .run();
  });
}

// ── Text wrapping ────────────────────────────────────────────────────────

function wrap(text, maxChars, maxLines = 3) {
  // Strip em dashes and other AI tells before wrapping
  const cleaned = sanitizeText(text);
  const words = cleaned.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) current = candidate;
    else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

// Matches the pill/stack formula in text-overlay.js.
// FONT_GLYPH_RATIO = (ascender + |descender|) / unitsPerEm for TikTok Sans Bold ≈ 1.28
const FONT_GLYPH_RATIO = 1.28;
function blockHeight(lineCount, fontSize) {
  const padY = Math.round(fontSize * 0.15);
  const glyphH = fontSize * FONT_GLYPH_RATIO;
  const pillH = Math.round(glyphH + 2 * padY);
  const radius = Math.round(fontSize * 0.2);
  const overlap = Math.round(radius * 1.1);
  const stackOffset = pillH - overlap;
  return (lineCount - 1) * stackOffset + pillH;
}

// ── Per-slide block builders ─────────────────────────────────────────────

// Y positions tuned for 1080x1350 (IG 4:5 carousel)
function coverBlocks({ title, subtitle }) {
  const blocks = [];

  const TITLE_FONT = 68;
  const titleLines = wrap(title, 22);
  const titleY = 290;
  blocks.push({ lines: titleLines, fontSize: TITLE_FONT, y: titleY });

  if (subtitle) {
    const SUB_FONT = 36;
    const subY = titleY + blockHeight(titleLines.length, TITLE_FONT) + 30;
    blocks.push({ lines: wrap(subtitle, 30), fontSize: SUB_FONT, y: subY });
  }

  // Swipe indicator — near bottom of 1350 frame
  blocks.push({ lines: ['swipe \u2192'], fontSize: 32, y: 1260 });
  return blocks;
}

function tipBlocks({ number, headline, clarifier }) {
  const blocks = [];

  // #N label
  blocks.push({ lines: [number], fontSize: 56, y: 330 });

  // Headline
  const HEAD_FONT = 42;
  const headY = 450;
  const headLines = wrap(headline, 30);
  blocks.push({ lines: headLines, fontSize: HEAD_FONT, y: headY });

  // Clarifier (smaller, below headline)
  const CLAR_FONT = 28;
  const clarY = headY + blockHeight(headLines.length, HEAD_FONT) + 25;
  blocks.push({ lines: wrap(clarifier, 44), fontSize: CLAR_FONT, y: clarY });

  return blocks;
}

function ctaBlocks(text) {
  let cleaned = String(text || '').charAt(0).toUpperCase() + String(text || '').slice(1);
  cleaned = cleaned.replace(/teachme\.to/gi, 'TeachMe.to');
  return [{ lines: wrap(cleaned, 32, 4), fontSize: 36, y: 240 }];
}

// ── Main per-slide render ────────────────────────────────────────────────

async function renderSlide(sourceImage, blocks, finalOutput) {
  const tempDir = join(paths.root, 'output', 'slideshows', '_tmp');
  mkdirSync(tempDir, { recursive: true });

  // 1. Scale/crop source to 1080x1920
  const scaled = join(tempDir, `_scaled_${Date.now()}.jpg`);
  await runFFmpeg(sourceImage, 'scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350', scaled);

  // 2. Render text overlay PNG via sharp
  const overlayPng = join(tempDir, `_overlay_${Date.now()}.png`);
  const pngBuffer = await renderTextOverlayPNG(blocks);
  writeFileSync(overlayPng, pngBuffer);

  // 3. Composite text overlay onto scaled image
  await compositeOverlay(scaled, overlayPng, finalOutput);

  // Cleanup
  try { unlinkSync(scaled); } catch {}
  try { unlinkSync(overlayPng); } catch {}
  return finalOutput;
}

// ── Slideshow renderer ───────────────────────────────────────────────────

export async function renderSlideshow(script, images) {
  const outDir = join(paths.root, 'output', 'slideshows', script.id, 'final');
  mkdirSync(outDir, { recursive: true });
  const rendered = [];

  // Slide 1 — cover
  try {
    const src = images.slides.find((s) => s.name === 'cover')?.path;
    if (src) {
      const out = join(outDir, 'slide-1.jpg');
      await renderSlide(src, coverBlocks(script.cover), out);
      rendered.push(out);
      log.info(`[${script.id}] Rendered cover slide`);
    }
  } catch (err) {
    log.error(`[${script.id}] Cover render failed: ${err.message}`);
  }

  // Slides 2-4 — tips
  for (let i = 0; i < script.tips.length; i++) {
    const src = images.slides.find((s) => s.name === `tip${i + 1}`)?.path;
    if (!src) continue;
    try {
      const out = join(outDir, `slide-${i + 2}.jpg`);
      await renderSlide(src, tipBlocks(script.tips[i]), out);
      rendered.push(out);
      log.info(`[${script.id}] Rendered tip${i + 1} slide`);
    } catch (err) {
      log.error(`[${script.id}] Tip${i + 1} render failed: ${err.message}`);
    }
  }

  // Slide 5 — CTA (text overlay first, then brand logo bar)
  try {
    const src = images.slides.find((s) => s.name === 'cta')?.path;
    if (src) {
      const out = join(outDir, 'slide-5.jpg');
      const tempDir = join(paths.root, 'output', 'slideshows', '_tmp');
      mkdirSync(tempDir, { recursive: true });
      const beforeLogo = join(tempDir, `_cta_${Date.now()}.jpg`);
      await renderSlide(src, ctaBlocks(script.cta.text), beforeLogo);
      await runLogoOverlay(beforeLogo, out);
      try { unlinkSync(beforeLogo); } catch {}
      rendered.push(out);
      log.info(`[${script.id}] Rendered CTA slide with logo`);
    }
  } catch (err) {
    log.error(`[${script.id}] CTA render failed: ${err.message}`);
  }

  return { id: script.id, slides: rendered };
}

export async function renderAllSlideshows(scriptsWithImages) {
  const results = [];
  for (const item of scriptsWithImages) {
    const result = await renderSlideshow(item, item.images);
    results.push({ ...item, final: result });
  }
  return results;
}
