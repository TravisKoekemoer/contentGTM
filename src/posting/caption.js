import { posting } from '../utils/config.js';
import { sanitizeText } from '../utils/text-sanitize.js';

// Skill-specific emoji clusters that get sprinkled in captions.
const SKILL_EMOJI = {
  baseball: ['⚾️', '🔥', '💪'],
  basketball: ['🏀', '🔥', '💪'],
  boxing: ['🥊', '🔥', '💪'],
  dance: ['💃', '🔥', '✨'],
  football: ['🏈', '🔥', '💪'],
  golf: ['⛳️', '🏌️', '🔥'],
  guitar: ['🎸', '🎶', '🔥'],
  piano: ['🎹', '🎶', '✨'],
  pickleball: ['🎾', '🔥', '💪'],
  singing: ['🎤', '🎶', '✨'],
  soccer: ['⚽️', '🔥', '💪'],
  surfing: ['🏄', '🌊', '🔥'],
  tennis: ['🎾', '🔥', '💪'],
  violin: ['🎻', '🎶', '✨'],
  yoga: ['🧘', '✨', '🌿'],
};

function emojisFor(skill) {
  return SKILL_EMOJI[skill] || ['🔥', '💪', '✨'];
}

export function buildCaption(script) {
  const skillDisplay = script.skill.charAt(0).toUpperCase() + script.skill.slice(1);
  const skillHashtags = posting.hashtagsBySkill[script.skill] || [];
  const allHashtags = [...skillHashtags, ...posting.globalHashtags];
  const hashtags = allHashtags.slice(0, 8).join(' ');
  const [e1, e2, e3] = emojisFor(script.skill);

  const hook = sanitizeText(script.hook);

  const lines = [
    `${e1} ${hook} ${e2}`,
    '',
    `👉 Find a ${skillDisplay} coach near you on TeachMe.to ${e3}`,
    `📲 Link in bio`,
    '',
    `💬 Tag a friend who needs to see this`,
    `💾 Save for later`,
    '',
    hashtags,
  ];

  return sanitizeText(lines.join('\n'));
}

export function buildSlideshowCaption(slideshow) {
  const skillDisplay = slideshow.skill.charAt(0).toUpperCase() + slideshow.skill.slice(1);
  const skillHashtags = posting.hashtagsBySkill[slideshow.skill] || [];
  const allHashtags = [...skillHashtags, ...posting.globalHashtags];
  const hashtags = allHashtags.slice(0, 8).join(' ');
  const [e1, e2, e3] = emojisFor(slideshow.skill);

  const title = sanitizeText(slideshow.cover?.title || `${skillDisplay} beginner guide`);
  const cta = sanitizeText(
    slideshow.cta?.text || `Ready to start? Book a ${skillDisplay} lesson on TeachMe.to`
  );

  const lines = [
    `${e1} ${title} ${e2}`,
    '',
    `${cta} ${e3}`,
    '',
    `📲 Find a ${skillDisplay} coach near you on TeachMe.to (link in bio)`,
    '',
    `💬 Tag a friend who needs this`,
    `💾 Save this for later`,
    `❤️ Double tap if you agree`,
    '',
    hashtags,
  ];

  return sanitizeText(lines.join('\n'));
}
