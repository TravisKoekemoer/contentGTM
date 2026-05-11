import OpenAI from 'openai';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { env, skills, paths, slideshowTemplates } from '../utils/config.js';
import { log } from '../utils/logger.js';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
mkdirSync(paths.scripts, { recursive: true });

const BASE_SYSTEM_PROMPT = `You are a content strategist writing 5-slide Instagram carousel scripts for TeachMe.to, a platform where people book 1-on-1 lessons for sports and skills.

FORMAT (strict, 5 slides):

Slide 1 — COVER:
- title: A provocative, scroll-stopping hook line. Max 7 words. Make them STOP scrolling.
- subtitle: A shorter second-line tease that adds intrigue. Max 6 words. Creates a curiosity gap that forces the swipe.
- imagePrompt: a casual, authentic UGC-style photo that instantly reads as the SPECIFIC skill — the skill's equipment or environment framed like a real person grabbed their phone. The viewer should identify the skill within a fraction of a second.

Slide 2, 3, 4 — ITEMS (the 3 main points of the slideshow):
- Each has: a number label ("#1", "#2", "#3"), a main line (max 12 words, punchy), and a clarifier line in parentheses (max 14 words).
- Image prompt: a candid UGC-style phone photo of a real person doing the SPECIFIC skill. The skill must be instantly recognizable — correct equipment, correct environment. Natural unfiltered daylight. Not posed or hero-shot; feels like a friend snapped it.

Slide 5 — CTA:
- A single sincere, lowercase-ish line that says the creator fixed their mistakes with a coach from TeachMe.to and the viewer should too. Max 25 words.
- Image prompt: a warm, real-feeling scene that is CLEARLY AND UNMISTAKABLY about the specific skill. The scene MUST show the skill's equipment, environment, or activity in an obvious way.
  Do NOT drift into generic "coach-student moments" that could be any activity. The skill must be instantly identifiable.
  STRICT IMAGE RULES:
  1. Do NOT include any logos, brand names, brand signage, shirt logos, sports brand marks, typography, or text of any kind inside the image. No Nike, Adidas, Wilson, Titleist, Callaway. No invented brands.
  2. Make sure the bottom 15% of the frame isn't cluttered — a narrow brand footer bar will sit there.
  3. UGC iPhone aesthetic (see GLOBAL IMAGE STYLE below).

GLOBAL IMAGE STYLE — apply to every imagePrompt in the script:
- "shot on iPhone 15, natural unfiltered daylight, UGC content style, candid casual framing, slight phone-camera grain, amateur composition but authentic" — bake this vibe into every prompt.
- Avoid language like "cinematic," "shallow depth of field," "bokeh," "atmospheric," "studio lighting," or "professional photograph." Those signal AI stock content.
- Prefer: "iPhone photo," "real texture," "imperfect but real," "casual perspective," "natural lighting," "unfiltered," "genuine moment," "deeper depth of field."
- Compositions should feel like a friend grabbed their phone, not a pro photographer setting up a shot.

FORBIDDEN CHARACTERS (never use in any text):
- Em dashes (—) — they signal "AI-generated" to trained eyes. Use a period or comma instead.
- En dashes (–) — same deal. Use a hyphen, period, or comma.
- Fancy quotation marks (" ") — use straight quotes if quotes are needed.

GENERAL RULES:
- All text is for ON-SCREEN READING, not spoken. Short, punchy, visual.
- Image prompts must be specific. Always portrait (9:16).
- NO people's faces close-up when possible — side profile, from behind, or mid-shot works better because AI is less reliable on close-up faces.
- No captions or visible text in the generated images (we add text in post).`;

function buildTemplateDirective(template, skill) {
  const sub = (s) => s.replace(/\{skill\}/g, skill);
  return `TEMPLATE: ${template.name}
Angle: ${sub(template.angle)}
Cover guidance: ${sub(template.coverHint)}
Item guidance: ${sub(template.itemHint)}

Each of the 3 items in this slideshow is a "${template.itemLabel}" — write items that fit that framing specifically, not generic tips.`;
}

export async function generateSlideshowScript(skill, templateId) {
  const template = slideshowTemplates.templates.find((t) => t.id === templateId);
  if (!template) throw new Error(`Unknown slideshow template: ${templateId}`);

  log.info(`[slideshow] Generating ${template.name} script for ${skill}...`);

  const userPrompt = `${buildTemplateDirective(template, skill)}

Write a 5-slide Instagram carousel script for beginner ${skill}. Follow the TEMPLATE directive above exactly. Be specific to ${skill}, not generic.`;

  const response = await openai.chat.completions.create({
    model: 'gpt-5.4-mini',
    messages: [
      { role: 'system', content: BASE_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'slideshow_script',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            cover: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                subtitle: { type: 'string' },
                imagePrompt: { type: 'string' },
              },
              required: ['title', 'subtitle', 'imagePrompt'],
              additionalProperties: false,
            },
            tips: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  number: { type: 'string' },
                  headline: { type: 'string' },
                  clarifier: { type: 'string' },
                  imagePrompt: { type: 'string' },
                },
                required: ['number', 'headline', 'clarifier', 'imagePrompt'],
                additionalProperties: false,
              },
            },
            cta: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                imagePrompt: { type: 'string' },
              },
              required: ['text', 'imagePrompt'],
              additionalProperties: false,
            },
          },
          required: ['cover', 'tips', 'cta'],
          additionalProperties: false,
        },
      },
    },
  });

  const script = JSON.parse(response.choices[0].message.content);
  log.info(`[slideshow] ${template.id}/${skill}: "${script.cover.title}"`);
  return { ...script, templateId };
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Generate slideshow scripts.
 *
 * Modes:
 *  - forceSkill + templateId: 1 specific skill+template
 *  - count=N, onePerSkill=true: one slideshow per skill (random template each)
 *  - count=N: N slideshows rotating skills × templates
 */
export async function generateSlideshowScripts({
  count = 1,
  forceSkill = null,
  templateId = null,
  onePerSkill = false,
} = {}) {
  // Build the (skill, templateId) plan
  let plan;

  if (forceSkill) {
    const tpl = templateId || randomTemplateId();
    plan = [{ skill: forceSkill, templateId: tpl }];
  } else if (onePerSkill) {
    // Every skill, each with a random template — all shuffled
    plan = shuffle(
      skills.skills.map((skill) => ({ skill, templateId: randomTemplateId() }))
    );
  } else {
    // Random pairs over N items — shuffled skill×template grid
    const grid = [];
    for (const skill of skills.skills) {
      for (const t of slideshowTemplates.templates) {
        grid.push({ skill, templateId: t.id });
      }
    }
    const shuffled = shuffle(grid);
    plan = Array.from({ length: count }, (_, i) => shuffled[i % shuffled.length]);
  }

  const results = [];
  for (let i = 0; i < plan.length; i++) {
    const { skill, templateId: tplId } = plan[i];
    try {
      const script = await generateSlideshowScript(skill, tplId);
      results.push({
        id: `slideshow_${String(i + 1).padStart(3, '0')}`,
        skill,
        templateId: tplId,
        ...script,
      });
    } catch (err) {
      log.error(`[slideshow] Failed for ${skill}/${tplId}: ${err.message}`);
    }
  }

  const outputFile = join(paths.scripts, `slideshow-batch-${new Date().toISOString().slice(0, 10)}.json`);
  writeFileSync(outputFile, JSON.stringify(results, null, 2));
  log.info(`[slideshow] Saved ${results.length} scripts to ${outputFile}`);
  return { outputFile, count: results.length, scripts: results };
}

function randomTemplateId() {
  const t = slideshowTemplates.templates;
  return t[Math.floor(Math.random() * t.length)].id;
}
