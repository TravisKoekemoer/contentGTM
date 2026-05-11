// Introspects Buffer's GraphQL schema to show us what mutations and inputs
// are available. Useful when our guessed queries don't match their schema.
//
// Usage:  node src/utils/buffer-schema.js

import { env } from './config.js';

async function query(q) {
  const r = await fetch('https://graphql.buffer.com/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.BUFFER_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: q }),
  });
  const text = await r.text();
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

async function main() {
  if (!env.BUFFER_ACCESS_TOKEN) {
    console.log('No BUFFER_ACCESS_TOKEN in .env');
    process.exit(1);
  }

  console.log('Introspecting Buffer GraphQL schema...\n');

  // Top-level: query + mutation types
  const typesRes = await query(`{
    __schema {
      queryType { name fields { name description args { name type { name kind ofType { name kind } } } type { name kind ofType { name kind } } } }
      mutationType { name fields { name description args { name type { name kind ofType { name kind } } } type { name kind ofType { name kind } } } }
    }
  }`);

  if (typesRes.errors) {
    console.log('Schema introspection errors:');
    console.log(JSON.stringify(typesRes.errors, null, 2));
    return;
  }
  if (!typesRes.data?.__schema) {
    console.log('Unexpected response:');
    console.log(JSON.stringify(typesRes, null, 2).slice(0, 2000));
    return;
  }

  const schema = typesRes.data.__schema;

  console.log('=== QUERY fields ===');
  for (const f of schema.queryType.fields) {
    const args = f.args.map((a) => `${a.name}: ${a.type.name || a.type.ofType?.name || a.type.kind}`).join(', ');
    console.log(`  ${f.name}(${args})`);
    if (f.description) console.log(`    ${f.description}`);
  }

  console.log('\n=== MUTATION fields ===');
  for (const f of schema.mutationType.fields) {
    const args = f.args.map((a) => `${a.name}: ${a.type.name || a.type.ofType?.name || a.type.kind}`).join(', ');
    console.log(`  ${f.name}(${args})`);
    if (f.description) console.log(`    ${f.description}`);
  }
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
