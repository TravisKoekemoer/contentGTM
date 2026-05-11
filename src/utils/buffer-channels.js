// Lists all Buffer channels (social accounts) connected to your account.
// Run after pasting BUFFER_ACCESS_TOKEN in .env to find the channel IDs
// you need for BUFFER_INSTAGRAM_CHANNEL_ID, BUFFER_FACEBOOK_CHANNEL_ID, etc.
//
// Usage:  node src/utils/buffer-channels.js

import { listChannels } from '../posting/buffer.js';

async function main() {
  console.log('Fetching Buffer channels...\n');

  try {
    const channels = await listChannels();

    if (!channels || (Array.isArray(channels) && channels.length === 0)) {
      console.log('No channels connected. Link your social accounts in the Buffer web app first.');
      return;
    }

    const list = Array.isArray(channels) ? channels : channels.profiles || channels.data || [];
    console.log(`Found ${list.length} connected channel(s):\n`);

    for (const ch of list) {
      const service = ch.service || ch.platform || 'unknown';
      const name = ch.formatted_username || ch.username || ch.name || ch.profile_name || '';
      const id = ch.id || ch._id;

      console.log(`  ${service.toUpperCase().padEnd(10)} ${name}`);
      console.log(`             id: ${id}\n`);
    }

    console.log('Copy the IDs you want into .env:');
    console.log('  BUFFER_INSTAGRAM_CHANNEL_ID=<id>');
    console.log('  BUFFER_FACEBOOK_CHANNEL_ID=<id>');
    console.log('  BUFFER_TIKTOK_CHANNEL_ID=<id>');
    console.log('  BUFFER_YOUTUBE_CHANNEL_ID=<id>');
  } catch (err) {
    console.error('Failed to list channels:', err.message);
    process.exit(1);
  }
}

main();
