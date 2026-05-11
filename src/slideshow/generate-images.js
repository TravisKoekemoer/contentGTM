import OpenAI from 'openai';
import { writeFileSync, mkdirSync, createReadStream, existsSync } from 'fs';
import { join } from 'path';
import { env, paths } from '../utils/config.js';
import { log } from '../utils/logger.js';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });

const IMAGE_MODEL = 'gpt-image-2';
const IMAGE_SIZE = '1024x1536';

async function generateOne(prompt) {
  const result = await openai.images.generate({
    model: IMAGE_MODEL,
    prompt,
    size: IMAGE_SIZE,
    n: 1,
  });
  const b64 = result.data[0].b64_json;
  const url = result.data[0].url;

  if (b64) return Buffer.from(b64, 'base64');
  if (url) {
    const res = await fetch(url);
    return Buffer.from(await res.arrayBuffer());
  }
  throw new Error('No image data returned');
}

// Generates all 5 images for a single slideshow, saves them to disk,
// returns the paths in order.
export async function generateImagesForSlideshow(script) {
  const slideDir = join(paths.root, 'output', 'slideshows', script.id);
  mkdirSync(slideDir, { recursive: true });

  // Collect the 5 image prompts in slide order
  const prompts = [
    { name: 'cover', prompt: script.cover.imagePrompt },
    ...script.tips.map((tip, i) => ({ name: `tip${i + 1}`, prompt: tip.imagePrompt })),
    { name: 'cta', prompt: script.cta.imagePrompt },
  ];

  const slides = [];
  for (const { name, prompt } of prompts) {
    const filename = `${name}.png`;
    const outputPath = join(slideDir, filename);

    try {
      log.info(`[${script.id}] Generating ${name} image...`);
      const buffer = await generateOne(prompt);
      writeFileSync(outputPath, buffer);
      log.info(`[${script.id}] Saved ${filename}`);
      slides.push({ name, path: outputPath });
    } catch (err) {
      log.error(`[${script.id}] Image generation failed for ${name}: ${err.message}`);
      slides.push({ name, path: null, error: err.message });
    }

    await new Promise((r) => setTimeout(r, 500));
  }

  return { id: script.id, slideDir, slides };
}

export async function generateAllImages(scripts) {
  log.info(`[slideshow] Generating images for ${scripts.length} slideshows...`);
  const results = [];
  for (const script of scripts) {
    const result = await generateImagesForSlideshow(script);
    results.push({ ...script, images: result });
  }
  return results;
}
