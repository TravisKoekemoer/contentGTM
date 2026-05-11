import OpenAI from 'openai';
import ffmpeg from 'fluent-ffmpeg';
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { env, paths } from '../utils/config.js';
import { log } from '../utils/logger.js';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });

// Modern comic/illustration aesthetic — describes the art style WITHOUT
// using words like "panel" or "frame" (those cause gpt-image to literally
// draw panel borders around the scene).
const PANEL_STYLE =
  'modern graphic illustration style, bold clean ink outlines, vivid flat colors with cel shading, ' +
  'dynamic cinematic composition, expressive character, ' +
  'full-bleed vertical 9:16 portrait image filling the entire frame edge-to-edge. ' +
  'NO borders, NO frames, NO panel lines, NO white space around the art. ' +
  'NO text, NO speech bubbles, NO captions, NO logos';

const IMAGE_MODEL = 'gpt-image-2';
const IMAGE_SIZE = '1024x1536';        // closest portrait; we upscale/crop in FFmpeg
const FRAME_RATE = 30;
const OUTPUT_W = 1080;
const OUTPUT_H = 1920;

// ── Image generation ─────────────────────────────────────────────────────

async function generatePanel(prompt, outputPath) {
  const result = await openai.images.generate({
    model: IMAGE_MODEL,
    prompt: `${prompt}. ${PANEL_STYLE}`,
    size: IMAGE_SIZE,
    n: 1,
  });
  const item = result.data[0];
  if (item.b64_json) {
    writeFileSync(outputPath, Buffer.from(item.b64_json, 'base64'));
  } else if (item.url) {
    const res = await fetch(item.url);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(outputPath, buf);
  } else {
    throw new Error('No image data returned');
  }
  return outputPath;
}

function buildPanelPrompts(script) {
  const vp = script.videoPrompts || {};
  return [
    vp.hook || `${script.skill} dynamic hero shot of a stylized character`,
    ...(script.body || []).map((point, i) =>
      vp.body?.[i] || `${script.skill} scene matching: ${point.slice(0, 80)}`
    ),
    vp.cta || `${script.skill} warm payoff scene, character smiling after success`,
  ];
}

export async function generatePanelsForScript(script) {
  const panelDir = join(paths.videos, script.id, 'panels');
  mkdirSync(panelDir, { recursive: true });

  const prompts = buildPanelPrompts(script);
  log.info(`[${script.id}] Generating ${prompts.length} comic panels...`);

  const panels = [];
  for (let i = 0; i < prompts.length; i++) {
    const panelPath = join(panelDir, `panel_${i + 1}.png`);
    try {
      await generatePanel(prompts[i], panelPath);
      log.info(`[${script.id}] Panel ${i + 1}/${prompts.length} saved`);
      panels.push(panelPath);
    } catch (err) {
      log.error(`[${script.id}] Panel ${i + 1} failed: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  return panels;
}

// ── Panel → video (Ken Burns + hard cuts, timed to voiceover) ───────────

// Builds an FFmpeg filter graph that shows each panel for its segment
// duration with a subtle zoom, then hard-cuts to the next panel.
export async function assemblePanelsToVideo(panels, segmentTiming, outputPath) {
  if (!panels.length) throw new Error('assemblePanelsToVideo: no panels');
  const pairCount = Math.min(panels.length, segmentTiming.length);
  if (pairCount < panels.length || pairCount < segmentTiming.length) {
    log.warn(`Panels: ${panels.length}, segments: ${segmentTiming.length}. Using ${pairCount}.`);
  }
  mkdirSync(dirname(outputPath), { recursive: true });

  return new Promise((resolve, reject) => {
    const cmd = ffmpeg();

    // Each panel: looping input for its segment duration
    for (let i = 0; i < pairCount; i++) {
      const duration = Math.max(0.5, segmentTiming[i].duration);
      cmd.input(panels[i]).inputOptions(['-loop', '1', '-t', String(duration), '-framerate', String(FRAME_RATE)]);
    }

    // Simple scale/crop per panel, then concat. No zoompan — it was causing
    // the "video stuck on panel 1" issue on some builds.
    const scaleFilters = [];
    for (let i = 0; i < pairCount; i++) {
      scaleFilters.push(
        `[${i}:v]scale=${OUTPUT_W}:${OUTPUT_H}:force_original_aspect_ratio=increase,` +
        `crop=${OUTPUT_W}:${OUTPUT_H},setsar=1,fps=${FRAME_RATE}[v${i}]`
      );
    }

    const concatInputs = Array.from({ length: pairCount }, (_, i) => `[v${i}]`).join('');
    const filterGraph = [
      ...scaleFilters,
      `${concatInputs}concat=n=${pairCount}:v=1:a=0[out]`,
    ].join(';');

    cmd
      .outputOptions([
        '-filter_complex', filterGraph,
        '-map', '[out]',
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '23',
        '-pix_fmt', 'yuv420p',
        '-r', String(FRAME_RATE),
      ])
      .output(outputPath)
      .on('end', () => resolve(outputPath))
      .on('error', reject)
      .run();
  });
}

// ── Top-level: one script → panel video ─────────────────────────────────

export async function buildPanelBackgroundVideo(script) {
  if (!script.voiceover?.timing) {
    throw new Error(`[${script.id}] No voiceover timing available — run voiceover generation first`);
  }

  const panels = await generatePanelsForScript(script);
  if (!panels.length) return { ...script, backgroundVideo: null };

  const outputPath = join(paths.videos, `${script.id}_bg.mp4`);
  await assemblePanelsToVideo(panels, script.voiceover.timing, outputPath);
  log.info(`[${script.id}] Panel background video assembled: ${script.id}_bg.mp4`);

  return {
    ...script,
    backgroundVideo: {
      path: outputPath,
      source: 'comic-panels',
      panelCount: panels.length,
    },
  };
}

export async function buildPanelBackgroundVideos(scripts) {
  const results = [];
  for (const script of scripts) {
    try {
      results.push(await buildPanelBackgroundVideo(script));
    } catch (err) {
      log.error(`[${script.id}] Panel background failed: ${err.message}`);
      results.push({ ...script, backgroundVideo: null });
    }
  }
  return results;
}
