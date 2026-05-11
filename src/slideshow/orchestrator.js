import { writeFileSync, readFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';
import { generateSlideshowScripts } from './generate-script.js';
import { generateAllImages } from './generate-images.js';
import { renderAllSlideshows } from './render.js';
import { paths } from '../utils/config.js';
import { log } from '../utils/logger.js';

const command = process.argv[2] || 'test';

// Re-render the most recent batch from existing images — skips script + image gen.
async function rerenderLatest() {
  const batchFiles = readdirSync(paths.scripts)
    .filter((f) => f.startsWith('slideshow-batch-') && f.endsWith('.json'))
    .sort()
    .reverse();

  if (batchFiles.length === 0) {
    log.error('No slideshow batch found. Run "npm run slideshow" first.');
    return;
  }

  const batchPath = join(paths.scripts, batchFiles[0]);
  const scripts = JSON.parse(readFileSync(batchPath, 'utf-8'));
  log.info(`[slideshow] Re-rendering ${scripts.length} slideshow(s) from ${batchFiles[0]}`);

  const withImages = scripts.map((script) => {
    const slideDir = join(paths.root, 'output', 'slideshows', script.id);
    const expected = ['cover', 'tip1', 'tip2', 'tip3', 'cta'];
    const slides = expected.map((name) => {
      const path = join(slideDir, `${name}.png`);
      return existsSync(path) ? { name, path } : { name, path: null };
    });
    return { ...script, images: { id: script.id, slideDir, slides } };
  });

  log.info('=== SLIDESHOW STAGE 3 (RERENDER): Text + Logo Rendering ===');
  const finals = await renderAllSlideshows(withImages);
  writeManifest(finals);
}

function writeManifest(finals) {
  const manifest = finals.map((item) => ({
    id: item.id,
    skill: item.skill,
    templateId: item.templateId,
    cover: item.cover,
    tips: item.tips,
    cta: item.cta,
    slides: item.final.slides,
  }));
  const date = new Date().toISOString().slice(0, 10);
  const manifestPath = join(paths.root, 'output', 'slideshows', `manifest-${date}.json`);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  log.info(`Manifest: ${manifestPath}`);
  log.info(`${finals.length} slideshows ready.`);
}

async function buildSlideshows(opts) {
  log.info('=== SLIDESHOW STAGE 1: Script Generation ===');
  const { scripts } = await generateSlideshowScripts(opts);

  log.info('=== SLIDESHOW STAGE 2: Image Generation ===');
  const withImages = await generateAllImages(scripts);

  log.info('=== SLIDESHOW STAGE 3: Text + Logo Rendering ===');
  const finals = await renderAllSlideshows(withImages);

  writeManifest(finals);
}

async function main() {
  switch (command) {
    case 'test':
      // Single pickleball slideshow, random template — fast iteration
      await buildSlideshows({ count: 1, forceSkill: 'pickleball' });
      log.info('Done. Run "npm run preview" to review.');
      break;

    case 'all':
      // One slideshow per skill (15 total), each with a different random template
      await buildSlideshows({ onePerSkill: true });
      log.info('Done. Run "npm run preview" to review.');
      break;

    case 'batch': {
      // npm run slideshow batch 30 — N slideshows across skills × templates
      const n = parseInt(process.argv[3], 10) || 15;
      await buildSlideshows({ count: n });
      log.info('Done. Run "npm run preview" to review.');
      break;
    }

    case 'skill': {
      // npm run slideshow skill golf [templateId]
      const skill = process.argv[3];
      const templateId = process.argv[4] || null;
      if (!skill) {
        console.log('Usage: npm run slideshow skill <skill> [templateId]');
        process.exit(1);
      }
      await buildSlideshows({ forceSkill: skill, templateId });
      log.info('Done. Run "npm run preview" to review.');
      break;
    }

    case 'render-only':
      await rerenderLatest();
      log.info('Done. Run "npm run preview" to review.');
      break;

    default:
      console.log('Commands:');
      console.log('  npm run slideshow              - Generate one pickleball slideshow (test)');
      console.log('  npm run slideshow all          - One slideshow per skill (15 total)');
      console.log('  npm run slideshow batch 30     - N slideshows across skills × templates');
      console.log('  npm run slideshow skill golf   - Generate slideshow for a specific skill (random template)');
      console.log('  npm run slideshow skill golf tips  - Generate for specific skill + template');
      console.log('  npm run slideshow render-only  - Re-render overlays on the latest batch (no API calls)');
      console.log('\nAvailable templates: tips, mistakes, signs, myths, why_lessons, quick_wins');
  }
}

main().catch((err) => {
  log.error(`Fatal: ${err.message}`);
  process.exit(1);
});
