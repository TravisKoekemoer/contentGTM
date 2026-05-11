import 'dotenv/config';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

function loadJSON(relativePath) {
  return JSON.parse(readFileSync(join(ROOT, relativePath), 'utf-8'));
}

export const skills = loadJSON('config/skills.json');
export const posting = loadJSON('config/posting.json');
export const slideshowTemplates = loadJSON('config/slideshow-templates.json');

export const env = {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  PEXELS_API_KEY: process.env.PEXELS_API_KEY,
  ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
  ELEVENLABS_VOICE_ID: process.env.ELEVENLABS_VOICE_ID,

  // Buffer handles all social posting
  BUFFER_ACCESS_TOKEN: process.env.BUFFER_ACCESS_TOKEN,
  BUFFER_INSTAGRAM_CHANNEL_ID: process.env.BUFFER_INSTAGRAM_CHANNEL_ID,
  BUFFER_FACEBOOK_CHANNEL_ID: process.env.BUFFER_FACEBOOK_CHANNEL_ID,
  BUFFER_TIKTOK_CHANNEL_ID: process.env.BUFFER_TIKTOK_CHANNEL_ID,
  BUFFER_YOUTUBE_CHANNEL_ID: process.env.BUFFER_YOUTUBE_CHANNEL_ID,

  VIDEOS_PER_BATCH: parseInt(process.env.VIDEOS_PER_BATCH || '200', 10),
  UTM_SOURCE: process.env.UTM_SOURCE || 'trav',
};

export const paths = {
  root: ROOT,
  scripts: join(ROOT, 'output', 'scripts'),
  videos: join(ROOT, 'output', 'videos'),
  voiceovers: join(ROOT, 'output', 'voiceovers'),
  finals: join(ROOT, 'output', 'finals'),
  logs: join(ROOT, 'output', 'logs'),
};
