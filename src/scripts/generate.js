import OpenAI from 'openai';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { env, skills, paths } from '../utils/config.js';
import { log } from '../utils/logger.js';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });

mkdirSync(paths.scripts, { recursive: true });

function getSeasonalContext(skill) {
  const now = new Date();
  const month = now.toLocaleString('en-US', { month: 'long' });
  const year = now.getFullYear();
  return `TODAY IS: ${month} ${year}. The skill is ${skill}. If there are any major events, seasons, trends, or cultural moments happening right now that relate to ${skill}, weave them in naturally. Don't force it — only reference something if it genuinely makes the script better.`;
}

const SYSTEM_PROMPT = `You are an aggressive, high-energy short-form video scriptwriter for TeachMe.to — a platform where people book 1-on-1 lessons for sports and skills. Your scripts run as voiceovers on TikTok and Instagram Reels.

TONE: Urgent, direct, slightly provocative. Like a hype friend who won't let you make excuses. NOT a corporate ad — raw and real. Sound like someone who LIVES on TikTok.

TRENDING FORMAT AWARENESS — use these viral hooks and structures naturally:
- "POV: you finally booked your first [skill] lesson"
- "Nobody asked but here's why [skill] changed my life"
- "Hot take: [bold opinion about the skill]"
- "The difference between you and someone who's actually good at [skill]"
- "Tell me you've never tried [skill] without telling me"
- "Things that just hit different: [skill related thing]"
- "This is your sign to..."
- "[Skill] really said: hold my beer"
- "Not me gatekeeping [skill] anymore"
Don't force these — only use them when they fit the template naturally. Mix them up. The goal is to sound native to the platform, not like a brand trying to be trendy.

STRUCTURE (spoken out loud, ~20 seconds):
1. HOOK (2 sec) — one line that stops the scroll. Bold statement, question, hot take, or trending format.
2. BODY (3 connected ideas that build on each other) — these should read as ONE flowing story, not 3 disconnected tips. Each sentence builds on the previous one. Use connective tissue like "from there," "next," "then," "and that's because," "but here's the thing," "so," "and finally." The listener should feel like they're being walked through a single idea, not hearing a bulleted list.
3. CTA (hard sell) — lands the narrative: "Book your first lesson on Teach Me dot T O. Link in bio. Stop overthinking it."

FLOW IS CRITICAL:
- The hook → body → CTA must read as ONE continuous narrative when spoken aloud. Test: read fullScript out loud — if it sounds like a list of 5 random sentences, rewrite it until it sounds like someone telling you a story.
- Each body point should reference or continue the previous one. Never hard-pivot topics between points.

RULES:
- fullScript must be 70–90 words total. Every word earns its place.
- Each body point is a single concise sentence — max 14 words, max 65 characters. Keep them punchy so they fit on two lines of on-screen text, but wire them together with connective words at the start of each.
- In the fullScript, always write the brand name as "Teach Me dot T O" (so the AI voice pronounces it correctly). Never write "TeachMe.to" in fullScript.
- Write as if someone is speaking fast and confidently to camera.
- No filler phrases like "honestly", "literally", "you know what I mean".
- Write for an AI voiceover — avoid homonyms and words that AI voices mispronounce (e.g. "breath" vs "breathe", "read" vs "read", "lead" vs "lead"). Use unambiguous words.
- Use full, clean sentences. End each sentence with a period. No dashes, semicolons, or ellipses — they cause the voice to hesitate or pause weirdly.
- No abbreviations (like "w/", "&", "etc.") — spell everything out.
- No unusual proper nouns, brand names, or acronyms other than "Teach Me dot T O" in the CTA.
- Reference the current season, trending events, or cultural moments when relevant — make the content feel timely, not generic.

You also produce per-segment VIDEO PROMPTS — these become individual COMIC BOOK PANELS (still illustrations) that display during each segment of the voiceover. One panel per segment: hook + each body point + CTA.

STYLE: modern comic book / graphic novel panel. Bold ink outlines, vivid flat colors, cel-shaded, dynamic cinematic composition. Single clear character per frame. Vertical 9:16.

PROMPT RULES FOR EACH PANEL:
- Describe ONE specific frozen moment — a frame from a story, not motion. Think "comic book panel" not "video clip."
- Specify character, pose, action (snapshot of motion), setting, mood. One sentence, 15–25 words.
- Each panel should feel like a progression from the one before — telling a visual story.
- Example for golf hook: "Low-angle comic panel of a determined golfer mid-backswing on a dramatic fairway at golden hour."
- Example for golf body tip: "Comic panel close-up of two relaxed hands loosely gripping a club, soft blur behind."
- Example for golf CTA: "Comic panel wide shot of a smiling golfer walking off a green with a coach, warm light."
- No text, no speech bubbles, no captions, no logos or brand names inside the panel.`;

function buildPrompt(template, skill, trait) {
  const templates = {
    signs_perfect: `Script angle: "3 signs ${skill} is literally made for you"
Make the viewer feel personally called out — like this was written about them specifically. Each sign should feel like an identity statement, not a generic trait. Make them think "wait, that's me." Then drive hard to TeachMe.to.`,

    first_lesson: `Script angle: "What actually happens in your first ${skill} lesson"
Destroy the fear of starting. Make it sound easy, fun, and low-stakes. Kill every excuse for not booking. End by making TeachMe.to sound like the obvious next move — instant, easy, no commitment.`,

    best_for_trait: `Script angle: "If you're ${trait}, ${skill} was literally built for you"
Make this feel like a revelation. Why does ${skill} fit ${trait} better than anything else? Create a strong sense of "I've been missing out." Drive urgency — book now on TeachMe.to before another week passes.`,

    stop_sleeping: `Script angle: "Everyone's sleeping on ${skill} and it's embarrassing"
Be provocative. Call out the person for not having tried it yet. Why is ${skill} underrated? What are they missing? Make them feel FOMO. End with a direct push to TeachMe.to.`,

    beginner_vs_6mo: `Script angle: "${skill}: day one vs 6 months later"
Paint a vivid before/after. Day one: awkward, clueless, intimidated. 6 months: confident, skilled, hooked. Make the transformation feel achievable. The only thing between them and that version of themselves is booking a lesson on TeachMe.to.`,

    quick_tips: `Script angle: "3 mistakes killing every beginner ${skill} player"
Make each mistake feel relatable and a little embarrassing. Then flip it — each one is fixed in one lesson. Drive home that a single lesson on TeachMe.to eliminates all three. Make it feel stupid NOT to book.`,

    pov_first_lesson: `Script angle: "POV: you finally booked your first ${skill} lesson"
Write in first-person present tense from the viewer's perspective as if they JUST booked. Walk through the immediate feelings, the tiny relief, the excitement, the way it actually plays out. Make the listener feel like they ARE the person already past the booking moment. The CTA at the end should land naturally as "you'll feel this too. Book your first lesson on Teach Me dot T O."`,

    thirty_day_storytime: `Script angle: "I tried ${skill} for 30 days. Here's what happened."
Tell a compressed, fast-paced storytime. Day 1 details, the wall they hit, the moment something clicked, where they ended up. Make it sound like a real personal journey, not a marketing message. Drop in that the change happened because of a coach found on Teach Me dot T O. Land the CTA as the viewer's invitation to do the same.`,

    nobody_tells_you: `Script angle: "Nobody tells ${skill} beginners this"
Open with a curiosity-gap promise: there is something coaches know that beginners don't. Reveal three insider truths that genuinely surprise the listener. Make them feel like they just got let in on a secret. Drive the CTA as "this is what a Teach Me dot T O coach teaches you in lesson one."`,

    stages_of_beginner: `Script angle: "The 5 stages of every ${skill} beginner"
Make a relatable, slightly self-deprecating progression every beginner goes through. Each stage should make the viewer think "that's literally me." End by revealing that stage 5 is when they finally book a lesson on Teach Me dot T O and stop wasting time stuck in the earlier stages. The whole script should feel like it could be a comment thread of beginners agreeing.`,
  };

  return templates[template];
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildBatch(count, forceSkill = null, onePerSkill = false, forceTemplateId = null) {
  const { templates, traits } = skills;
  const targetSkills = forceSkill ? [forceSkill] : skills.skills;
  const targetTemplates = forceTemplateId
    ? templates.filter((t) => t.id === forceTemplateId)
    : templates;

  if (forceTemplateId && targetTemplates.length === 0) {
    throw new Error(`Unknown video template: ${forceTemplateId}`);
  }

  let combos;

  if (onePerSkill) {
    combos = shuffle(targetSkills).map((skill) => ({
      skill,
      templateId: forceTemplateId || targetTemplates[Math.floor(Math.random() * targetTemplates.length)].id,
    }));
  } else {
    const grid = [];
    for (const skill of targetSkills) {
      for (const template of targetTemplates) {
        grid.push({ skill, templateId: template.id });
      }
    }
    combos = shuffle(grid);
  }

  const batch = [];
  let traitIdx = 0;

  for (let i = 0; i < count; i++) {
    const combo = combos[i % combos.length];
    const trait = traits[traitIdx % traits.length];
    if (combo.templateId === 'best_for_trait') traitIdx++;

    batch.push({
      index: i,
      templateId: combo.templateId,
      skill: combo.skill,
      trait: combo.templateId === 'best_for_trait' ? trait : null,
    });
  }

  return batch;
}

async function generateScript(item) {
  const seasonal = getSeasonalContext(item.skill);
  const userPrompt = `${seasonal}\n\n${buildPrompt(item.templateId, item.skill, item.trait)}`;

  const response = await openai.chat.completions.create({
    model: 'gpt-5.4-mini',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'video_script',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            hook: { type: 'string', description: 'First 2 seconds — attention grabber' },
            body: {
              type: 'array',
              items: { type: 'string' },
              description: '3-4 key points',
            },
            cta: { type: 'string', description: 'Call to action' },
            fullScript: { type: 'string', description: 'Complete voiceover script read start to finish' },
            videoPrompts: {
              type: 'object',
              description: 'Per-segment Sora video prompts for a trendy multi-clip reel',
              properties: {
                hook: { type: 'string', description: 'Sora prompt for the hook clip' },
                body: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'One Sora prompt per body point, in order',
                },
                cta: { type: 'string', description: 'Sora prompt for the CTA closer clip' },
              },
              required: ['hook', 'body', 'cta'],
              additionalProperties: false,
            },
          },
          required: ['hook', 'body', 'cta', 'fullScript', 'videoPrompts'],
          additionalProperties: false,
        },
      },
    },
  });

  return JSON.parse(response.choices[0].message.content);
}

export async function generateScripts(count = env.VIDEOS_PER_BATCH, forceSkill = null, onePerSkill = false, forceTemplateId = null) {
  log.info(`Generating ${count} scripts${forceSkill ? ` for ${forceSkill}` : ''}${forceTemplateId ? ` (template: ${forceTemplateId})` : ''}...`);
  const batch = buildBatch(count, forceSkill, onePerSkill, forceTemplateId);
  const results = [];

  // Process in chunks of 10 to respect rate limits
  const CHUNK_SIZE = 10;
  for (let i = 0; i < batch.length; i += CHUNK_SIZE) {
    const chunk = batch.slice(i, i + CHUNK_SIZE);
    const chunkResults = await Promise.all(
      chunk.map(async (item) => {
        try {
          const script = await generateScript(item);
          log.info(`[${item.index + 1}/${count}] Generated: ${item.templateId} × ${item.skill}`);
          return {
            id: `video_${String(item.index + 1).padStart(3, '0')}`,
            skill: item.skill,
            templateId: item.templateId,
            trait: item.trait,
            ...script,
          };
        } catch (err) {
          log.error(`[${item.index + 1}/${count}] Failed: ${item.templateId} × ${item.skill} — ${err.message}`);
          return null;
        }
      })
    );
    results.push(...chunkResults.filter(Boolean));
  }

  const outputFile = join(paths.scripts, `batch-${new Date().toISOString().slice(0, 10)}.json`);
  writeFileSync(outputFile, JSON.stringify(results, null, 2));
  log.info(`Saved ${results.length} scripts to ${outputFile}`);
  return { outputFile, count: results.length };
}
