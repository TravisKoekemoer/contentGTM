import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { join } from 'path';
import readline from 'readline';
import { generateScripts } from './scripts/generate.js';
import { buildPanelBackgroundVideos } from './video/panels.js';
import { generateVoiceovers } from './voiceover/generate.js';
import { assembleAll } from './assembly/assemble.js';
import { postVideo } from './posting/buffer.js';
import { buildCaption } from './posting/caption.js';
import { paths } from './utils/config.js';
import { log } from './utils/logger.js';

const command = process.argv[2] || 'help';

// ── Approval prompt ──────────────────────────────────────────────────────────

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    });
  });
}

async function approvePosting(videos) {
  console.log('\n━━━ POSTING APPROVAL ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  videos.forEach((v, i) => {
    console.log(`${i + 1}. [${v.id}] ${v.skill.toUpperCase()} — ${v.templateId}`);
    console.log(`   File: ${v.finalVideo.path}`);
    console.log(`   Caption preview: ${v.caption.split('\n')[0]}\n`);
  });
  console.log(`━━━ ${videos.length} videos will post to Facebook + Instagram ━━━━━━━━━━━\n`);

  const answer = await ask('Approve and post all? (y/n): ');
  return answer === 'y' || answer === 'yes';
}

// ── Stages ───────────────────────────────────────────────────────────────────

async function generate(count, forceSkill = null, onePerSkill = false, forceTemplateId = null) {
  log.info('=== STAGE 1: Script Generation ===');
  const { outputFile } = await generateScripts(count, forceSkill, onePerSkill, forceTemplateId);

  const scripts = JSON.parse(readFileSync(outputFile, 'utf-8'));

  log.info('=== STAGE 2: Voiceover (produces segment timing) ===');
  const withVoiceover = await generateVoiceovers(scripts);

  log.info('=== STAGE 3: Comic Panels → Background Video ===');
  const withVideo = await buildPanelBackgroundVideos(withVoiceover);

  log.info('=== STAGE 4: Assembly ===');
  const finals = await assembleAll(withVideo);

  const manifest = finals.map((v) => ({
    id: v.id,
    skill: v.skill,
    templateId: v.templateId,
    finalVideo: v.finalVideo,
    caption: buildCaption(v),
  }));

  const date = new Date().toISOString().slice(0, 10);
  const manifestPath = join(paths.finals, `manifest-${date}.json`);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  // Caption sheet for manual TikTok posting
  const captionSheet = manifest.map((v, i) =>
    `--- Video ${i + 1}: ${v.id} (${v.skill}) ---\nFile: ${v.finalVideo.path}\n\nCaption:\n${v.caption}\n`
  ).join('\n');
  const captionPath = join(paths.finals, `tiktok-captions-${date}.txt`);
  writeFileSync(captionPath, captionSheet);

  log.info(`Pipeline complete. ${finals.length} videos ready.`);
  log.info(`Manifest: ${manifestPath}`);
  log.info(`TikTok caption sheet: ${captionPath}`);

  return manifestPath;
}

async function post(manifestFile) {
  const manifestPath = manifestFile || findLatestManifest();
  const videos = JSON.parse(readFileSync(manifestPath, 'utf-8'));

  const approved = await approvePosting(videos);
  if (!approved) {
    log.info('Posting cancelled by user.');
    return;
  }

  log.info(`=== STAGE 5: Posting ${videos.length} videos via Buffer ===`);

  for (const video of videos) {
    const result = await postVideo(video, video.caption);
    log.info(`[${video.id}] ${result.success ? 'Posted via Buffer' : 'Post failed: ' + result.error}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

function findLatestManifest() {
  const files = readdirSync(paths.finals)
    .filter((f) => f.startsWith('manifest-') && f.endsWith('.json'))
    .sort()
    .reverse();

  if (files.length === 0) throw new Error('No manifest found. Run "generate" or "test" first.');
  return join(paths.finals, files[0]);
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function main() {
  switch (command) {
    case 'test':
      // Locked to golf + "3 beginner mistakes" template (quick_tips) while iterating
      await generate(1, 'golf', false, 'quick_tips');
      log.info('Done. Run "npm run preview" to review before posting.');
      break;

    case 'generate':
      await generate(); // Uses VIDEOS_PER_BATCH from .env (default 200)
      break;

    case 'post':
      await post(process.argv[3]);
      break;

    case 'all':
      const mp = await generate();
      await post(mp);
      break;

    default:
      console.log('Commands:');
      console.log('  npm run test      — Generate 15 videos (one per skill) + post');
      console.log('  npm run generate  — Generate 200 videos (no posting)');
      console.log('  npm run post      — Post latest generated batch');
      console.log('  npm run pipeline  — Generate 200 + post all');
  }
}

main().catch((err) => {
  log.error(`Fatal: ${err.message}`);
  process.exit(1);
});
