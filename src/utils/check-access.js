import { env } from './config.js';

async function main() {
  if (!env.OPENAI_API_KEY) {
    console.log('❌ No OPENAI_API_KEY found in .env');
    process.exit(1);
  }

  console.log('Checking OpenAI access for your key...\n');

  const response = await fetch('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
  });

  if (!response.ok) {
    const err = await response.text();
    console.log(`❌ API error ${response.status}: ${err}`);
    process.exit(1);
  }

  const data = await response.json();
  const ids = data.data.map((m) => m.id).sort();

  const categories = {
    'GPT models': ids.filter((id) => id.startsWith('gpt-')),
    'Reasoning (o-series)': ids.filter((id) => /^o\d/.test(id)),
    'Image generation': ids.filter((id) => id.includes('image') || id.includes('dall-e')),
    'Video (Sora)': ids.filter((id) => id.toLowerCase().includes('sora')),
    'Speech (Whisper + TTS)': ids.filter((id) => id.includes('whisper') || id.includes('tts')),
    'Embeddings': ids.filter((id) => id.startsWith('text-embedding')),
  };

  for (const [category, models] of Object.entries(categories)) {
    console.log(`${models.length ? '✅' : '❌'} ${category} (${models.length})`);
    models.forEach((m) => console.log(`    • ${m}`));
    console.log('');
  }

  console.log(`Total models available: ${ids.length}`);
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
