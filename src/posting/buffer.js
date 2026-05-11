import { readFileSync } from 'fs';
import { basename, extname } from 'path';
import { env } from '../utils/config.js';
import { log } from '../utils/logger.js';

// Buffer's GraphQL API. Real endpoint (confirmed from developers.buffer.com):
const BUFFER_API = 'https://api.buffer.com';

// ── GraphQL helper ───────────────────────────────────────────────────────

async function gql(query, variables = {}) {
  if (!env.BUFFER_ACCESS_TOKEN) {
    throw new Error('BUFFER_ACCESS_TOKEN not set in .env');
  }

  const response = await fetch(BUFFER_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.BUFFER_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  const body = await response.text();
  let parsed;
  try { parsed = JSON.parse(body); } catch { parsed = { raw: body }; }

  if (!response.ok) {
    throw new Error(`Buffer ${response.status}: ${JSON.stringify(parsed).slice(0, 600)}`);
  }
  if (parsed.errors) {
    throw new Error(`Buffer GraphQL errors: ${JSON.stringify(parsed.errors).slice(0, 600)}`);
  }
  return parsed.data;
}

// ── Channels ─────────────────────────────────────────────────────────────

export async function listChannels() {
  const query = `
    query {
      channels {
        id
        service
        name
        serviceUsername
      }
    }
  `;
  try {
    const data = await gql(query);
    return data.channels || [];
  } catch (err) {
    // Fallback schema shape
    const fallback = `query { organizations { channels { id service name serviceUsername } } }`;
    const data = await gql(fallback);
    return (data.organizations || []).flatMap((o) => o.channels || []);
  }
}

// ── Temp public hosting for images ───────────────────────────────────────

// Buffer needs publicly fetchable image URLs. We upload each slide to
// tmpfiles.org to get a temporary URL (valid ~60 min) that Buffer can
// download and attach to the post.
function contentTypeFor(filePath) {
  const ext = extname(filePath).toLowerCase();
  return (
    { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
      '.mp4': 'video/mp4', '.mov': 'video/quicktime' }[ext] || 'application/octet-stream'
  );
}

async function uploadForHosting(filePath) {
  const fileBuffer = readFileSync(filePath);
  const filename = basename(filePath);
  const mimeType = contentTypeFor(filePath);

  const form = new FormData();
  form.append('file', new Blob([fileBuffer], { type: mimeType }), filename);

  const response = await fetch('https://tmpfiles.org/api/v1/upload', {
    method: 'POST',
    body: form,
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Hosting upload failed: ${response.status} ${body}`);
  }
  const data = await response.json();
  if (!data?.data?.url) throw new Error(`Unexpected hosting response: ${JSON.stringify(data)}`);
  return data.data.url.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
}

// ── Create a post on a single channel ────────────────────────────────────
//
// Buffer's GraphQL API has no "publish now" mode. To post immediately we
// schedule for ~60 seconds from now — Buffer fires the post as soon as the
// dueAt timestamp passes.
async function createPostOnChannel({ channelId, text, mediaUrls, isVideo = false, dueAt = null, instagramType = 'post', postNow = true }) {
  // Default to "post now" — 60s in the future so Buffer publishes immediately
  if (!dueAt && postNow) {
    dueAt = new Date(Date.now() + 60 * 1000).toISOString();
  }
  const mode = dueAt ? 'customScheduled' : 'addToQueue';

  const mutation = `
    mutation($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename
        ... on PostActionSuccess {
          post { id text dueAt }
        }
        ... on MutationError {
          message
        }
      }
    }
  `;

  // Buffer expects videos under `assets.videos` and images under `assets.images`
  const assets = isVideo
    ? { videos: mediaUrls.map((url) => ({ url })) }
    : { images: mediaUrls.map((url) => ({ url })) };

  const input = {
    text,
    channelId,
    schedulingType: 'automatic',
    mode,
    assets,
    metadata: {
      instagram: {
        type: instagramType,
        shouldShareToFeed: true,   // required by Buffer's IG schema
      },
    },
    ...(dueAt ? { dueAt } : {}),
  };

  const data = await gql(mutation, { input });
  const result = data.createPost;

  if (result?.__typename === 'PostActionSuccess') {
    return { success: true, post: result.post };
  }
  // MutationError, UnexpectedError, or any other error typename
  const msg = result?.message || JSON.stringify(result);
  throw new Error(`Buffer: ${msg}`);
}

// ── Public wrappers ──────────────────────────────────────────────────────

// Instagram-only for now; FB/TikTok/YouTube get wired in later
function collectChannelsFor(_type) {
  const ids = [];
  if (env.BUFFER_INSTAGRAM_CHANNEL_ID) ids.push(env.BUFFER_INSTAGRAM_CHANNEL_ID);
  return ids;
}

async function postToChannelsWithMedia({ id, channelIds, caption, mediaFiles, instagramType, isVideo = false }) {
  log.info(`[${id}] Buffer: uploading ${mediaFiles.length} file(s) to temp host...`);
  const mediaUrls = await Promise.all(mediaFiles.map(uploadForHosting));

  log.info(`[${id}] Buffer: creating ${instagramType} post on ${channelIds.length} channel(s)...`);
  const results = [];
  for (const channelId of channelIds) {
    try {
      const res = await createPostOnChannel({ channelId, text: caption, mediaUrls, isVideo, instagramType });
      results.push({ channelId, success: true, post: res.post });
    } catch (err) {
      log.error(`[${id}] Buffer channel ${channelId} failed: ${err.message}`);
      results.push({ channelId, success: false, error: err.message });
    }
  }
  return results;
}

export async function postVideo(video, caption) {
  try {
    const channelIds = collectChannelsFor('video');
    if (!channelIds.length) return { success: false, error: 'No Buffer channels configured' };

    const results = await postToChannelsWithMedia({
      id: video.id,
      channelIds,
      caption,
      mediaFiles: [video.finalVideo.path],
      instagramType: 'reel',
      isVideo: true,
    });
    const anySuccess = results.some((r) => r.success);
    return { success: anySuccess, data: results };
  } catch (err) {
    log.error(`[${video.id}] Buffer video post failed: ${err.message}`);
    return { success: false, error: err.message };
  }
}

export async function postSlideshow(slideshow, caption) {
  try {
    const channelIds = collectChannelsFor('slideshow');
    if (!channelIds.length) return { success: false, error: 'No Buffer channels configured' };

    const results = await postToChannelsWithMedia({
      id: slideshow.id,
      channelIds,
      caption,
      mediaFiles: slideshow.slides,
      instagramType: 'post',
      isVideo: false,
    });
    const anySuccess = results.some((r) => r.success);
    return { success: anySuccess, data: results };
  } catch (err) {
    log.error(`[${slideshow.id}] Buffer slideshow post failed: ${err.message}`);
    return { success: false, error: err.message };
  }
}
