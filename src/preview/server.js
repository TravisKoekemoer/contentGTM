import express from 'express';
import { readFileSync, readdirSync, statSync, createReadStream, existsSync } from 'fs';
import { join } from 'path';
import { paths } from '../utils/config.js';
import { postVideo, postSlideshow } from '../posting/buffer.js';
import { buildSlideshowCaption } from '../posting/caption.js';
import { log } from '../utils/logger.js';

const app = express();
app.use(express.json());

// Explicit range-request video streaming — required for smooth browser playback
app.get('/videos/:filename', (req, res) => {
  const videoPath = join(paths.finals, req.params.filename);

  if (!existsSync(videoPath)) return res.status(404).send('Not found');

  const { size } = statSync(videoPath);
  const range = req.headers.range;

  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : size - 1;
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
    });
    createReadStream(videoPath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': size,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'video/mp4',
    });
    createReadStream(videoPath).pipe(res);
  }
});

// Serve slideshow slide images
app.get('/slideshow-images/:id/:filename', (req, res) => {
  const imagePath = join(paths.root, 'output', 'slideshows', req.params.id, 'final', req.params.filename);
  if (!existsSync(imagePath)) return res.status(404).send('Not found');
  res.setHeader('Content-Type', 'image/jpeg');
  createReadStream(imagePath).pipe(res);
});

// ── State ───────────────────────────────────────────────────────────────────

let manifest = [];
let approvals = {};
let postStatus = {};

let slideshowManifest = [];
let slideshowApprovals = {};
let slideshowPostStatus = {};

function loadManifest() {
  const files = readdirSync(paths.finals)
    .filter((f) => f.startsWith('manifest-') && f.endsWith('.json'))
    .sort()
    .reverse();

  if (files.length === 0) return [];

  const data = JSON.parse(readFileSync(join(paths.finals, files[0]), 'utf-8'));
  data.forEach((v) => {
    if (!(v.id in approvals)) approvals[v.id] = false;
    if (!(v.id in postStatus)) postStatus[v.id] = 'pending';
  });
  return data;
}

function loadSlideshowManifest() {
  const dir = join(paths.root, 'output', 'slideshows');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => f.startsWith('manifest-') && f.endsWith('.json'))
    .sort()
    .reverse();

  if (files.length === 0) return [];

  const data = JSON.parse(readFileSync(join(dir, files[0]), 'utf-8'));
  data.forEach((s) => {
    if (!(s.id in slideshowApprovals)) slideshowApprovals[s.id] = false;
    if (!(s.id in slideshowPostStatus)) slideshowPostStatus[s.id] = 'pending';
  });
  return data;
}

// ── API ─────────────────────────────────────────────────────────────────────

app.get('/api/videos', (_req, res) => {
  manifest = loadManifest();
  const videos = manifest.map((v) => ({
    ...v,
    approved: approvals[v.id] || false,
    status: postStatus[v.id] || 'pending',
    videoUrl: `/videos/${v.id}.mp4`,
  }));
  res.json(videos);
});

app.post('/api/videos/:id/approve', (req, res) => {
  const { id } = req.params;
  approvals[id] = !approvals[id];
  res.json({ id, approved: approvals[id] });
});

app.post('/api/videos/approve-all', (_req, res) => {
  const allApproved = manifest.every((v) => approvals[v.id]);
  manifest.forEach((v) => (approvals[v.id] = !allApproved));
  res.json({ approved: !allApproved });
});

app.post('/api/post', async (_req, res) => {
  const toPost = manifest.filter((v) => approvals[v.id] && postStatus[v.id] === 'pending');

  if (toPost.length === 0) {
    return res.json({ message: 'No approved videos to post.' });
  }

  res.json({ message: `Posting ${toPost.length} videos via Buffer...` });

  for (const video of toPost) {
    postStatus[video.id] = 'posting';
    try {
      const result = await postVideo(video, video.caption);
      postStatus[video.id] = result.success ? 'posted' : 'failed';
    } catch (err) {
      postStatus[video.id] = 'failed';
      log.error(`[${video.id}] Post failed: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
});

// ── Slideshow API ───────────────────────────────────────────────────────────

app.get('/api/slideshows', (_req, res) => {
  slideshowManifest = loadSlideshowManifest();
  const slideshows = slideshowManifest.map((s) => {
    const slideCount = (s.slides || []).length;
    const slideUrls = Array.from({ length: slideCount }, (_, i) =>
      `/slideshow-images/${s.id}/slide-${i + 1}.jpg`
    );
    return {
      id: s.id,
      skill: s.skill,
      cover: s.cover,
      tips: s.tips,
      cta: s.cta,
      slideUrls,
      caption: buildSlideshowCaption(s),
      approved: slideshowApprovals[s.id] || false,
      status: slideshowPostStatus[s.id] || 'pending',
    };
  });
  res.json(slideshows);
});

app.post('/api/slideshows/:id/approve', (req, res) => {
  const { id } = req.params;
  slideshowApprovals[id] = !slideshowApprovals[id];
  res.json({ id, approved: slideshowApprovals[id] });
});

app.post('/api/slideshows/approve-all', (_req, res) => {
  const allApproved = slideshowManifest.every((s) => slideshowApprovals[s.id]);
  slideshowManifest.forEach((s) => (slideshowApprovals[s.id] = !allApproved));
  res.json({ approved: !allApproved });
});

app.post('/api/slideshows/post', async (_req, res) => {
  log.info(`[/api/slideshows/post] hit — approved map has ${Object.keys(slideshowApprovals).filter((k) => slideshowApprovals[k]).length} approved ids`);
  log.info(`[/api/slideshows/post] manifest has ${slideshowManifest.length} slideshows`);

  const toPost = slideshowManifest.filter(
    (s) => slideshowApprovals[s.id] && slideshowPostStatus[s.id] === 'pending'
  );
  log.info(`[/api/slideshows/post] toPost count: ${toPost.length}`);

  if (toPost.length === 0) {
    log.warn('[/api/slideshows/post] nothing to post — are slideshows approved?');
    return res.json({ message: 'No approved slideshows to post.' });
  }

  res.json({ message: `Posting ${toPost.length} slideshows via Buffer...` });

  for (const s of toPost) {
    slideshowPostStatus[s.id] = 'posting';
    try {
      log.info(`[${s.id}] Starting Buffer post flow...`);
      const caption = buildSlideshowCaption(s);
      log.info(`[${s.id}] Caption length: ${caption.length} chars`);
      const result = await postSlideshow(s, caption);
      slideshowPostStatus[s.id] = result.success ? 'posted' : 'failed';
      log.info(`[${s.id}] Result: ${result.success ? 'POSTED' : 'FAILED'} ${result.error ? '- ' + result.error : ''}`);
    } catch (err) {
      slideshowPostStatus[s.id] = 'failed';
      log.error(`[${s.id}] Slideshow post failed: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
});

// ── Dashboard HTML ──────────────────────────────────────────────────────────

app.get('/', (_req, res) => {
  res.send(DASHBOARD_HTML);
});

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>ContentGTM — Preview Dashboard</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: #0a0a0a;
    color: #e0e0e0;
    min-height: 100vh;
  }

  header {
    background: #111;
    border-bottom: 1px solid #222;
    padding: 16px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    position: sticky;
    top: 0;
    z-index: 100;
  }

  header h1 {
    font-size: 20px;
    font-weight: 600;
    color: #fff;
  }

  header h1 span { color: #7c5cfc; }

  .header-actions {
    display: flex;
    gap: 10px;
    align-items: center;
  }

  .stats {
    font-size: 13px;
    color: #888;
    margin-right: 12px;
  }

  .stats b { color: #7c5cfc; }

  button {
    padding: 8px 16px;
    border: none;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s;
  }

  .btn-approve {
    background: #1a1a2e;
    color: #7c5cfc;
    border: 1px solid #7c5cfc;
  }
  .btn-approve:hover { background: #7c5cfc; color: #fff; }

  .btn-post {
    background: #7c5cfc;
    color: #fff;
  }
  .btn-post:hover { background: #6a4ce0; }
  .btn-post:disabled { opacity: 0.4; cursor: not-allowed; }

  .filters {
    padding: 12px 24px;
    background: #111;
    border-bottom: 1px solid #1a1a1a;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .filter-btn {
    padding: 5px 12px;
    background: #1a1a1a;
    color: #aaa;
    border-radius: 20px;
    font-size: 12px;
    border: 1px solid #333;
  }
  .filter-btn.active { background: #7c5cfc; color: #fff; border-color: #7c5cfc; }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
    gap: 16px;
    padding: 24px;
  }

  .card {
    background: #141414;
    border-radius: 12px;
    overflow: hidden;
    border: 2px solid transparent;
    transition: border-color 0.2s;
  }

  .card.approved { border-color: #7c5cfc; }
  .card.posted { border-color: #22c55e; opacity: 0.7; }
  .card.failed { border-color: #ef4444; }

  .card video {
    width: 100%;
    aspect-ratio: 9/16;
    background: #000;
    object-fit: contain;
    max-height: 400px;
  }

  .card-body { padding: 12px 16px; }

  .card-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }

  .badge {
    padding: 3px 8px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
  }

  .badge-skill { background: #1e293b; color: #60a5fa; }
  .badge-template { background: #1a1a2e; color: #a78bfa; }

  .status-dot {
    width: 8px; height: 8px;
    border-radius: 50%;
    margin-left: auto;
  }
  .status-dot.pending { background: #666; }
  .status-dot.posting { background: #f59e0b; animation: pulse 1s infinite; }
  .status-dot.posted { background: #22c55e; }
  .status-dot.failed { background: #ef4444; }

  @keyframes pulse { 50% { opacity: 0.3; } }

  .caption {
    font-size: 12px;
    color: #999;
    line-height: 1.5;
    white-space: pre-wrap;
    max-height: 80px;
    overflow-y: auto;
    margin-top: 6px;
  }

  .card-actions {
    padding: 8px 16px 12px;
    display: flex;
    gap: 8px;
  }

  .card-actions button { flex: 1; font-size: 12px; padding: 6px; }

  .btn-toggle {
    background: #1a1a1a;
    color: #aaa;
    border: 1px solid #333;
  }
  .btn-toggle.on { background: #7c5cfc; color: #fff; border-color: #7c5cfc; }

  .toast {
    position: fixed;
    bottom: 24px;
    right: 24px;
    padding: 12px 20px;
    background: #7c5cfc;
    color: #fff;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 500;
    transform: translateY(100px);
    opacity: 0;
    transition: all 0.3s;
    z-index: 200;
  }
  .toast.show { transform: translateY(0); opacity: 1; }

  .empty {
    text-align: center;
    padding: 80px 24px;
    color: #666;
  }
  .empty h2 { font-size: 24px; margin-bottom: 8px; color: #888; }

  /* Tab switcher */
  .tabs {
    display: flex;
    gap: 4px;
    background: #1a1a1a;
    padding: 4px;
    border-radius: 8px;
    margin-right: 12px;
  }
  .tab {
    padding: 6px 14px;
    background: transparent;
    color: #888;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    border: none;
  }
  .tab.active { background: #7c5cfc; color: #fff; }

  /* Carousel for slideshow cards */
  .carousel {
    position: relative;
    width: 100%;
    aspect-ratio: 9/16;
    background: #000;
    overflow: hidden;
    max-height: 500px;
  }
  .carousel-track {
    display: flex;
    width: 100%;
    height: 100%;
    transition: transform 0.3s ease;
  }
  .carousel-slide {
    flex: 0 0 100%;
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #000;
  }
  .carousel-nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    background: rgba(0,0,0,0.6);
    color: #fff;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 2;
    font-size: 18px;
    border: none;
  }
  .carousel-nav:hover { background: rgba(0,0,0,0.85); }
  .carousel-nav.prev { left: 10px; }
  .carousel-nav.next { right: 10px; }
  .carousel-nav:disabled { opacity: 0.25; cursor: not-allowed; }
  .carousel-dots {
    position: absolute;
    bottom: 10px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 6px;
    z-index: 2;
  }
  .carousel-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: rgba(255,255,255,0.4);
    cursor: pointer;
    border: none;
    padding: 0;
  }
  .carousel-dot.active { background: #fff; }
</style>
</head>
<body>

<header>
  <h1><span>ContentGTM</span> Preview</h1>
  <div class="header-actions">
    <div class="tabs">
      <button class="tab active" id="tab-videos" onclick="setTab('videos')">Videos</button>
      <button class="tab" id="tab-slideshows" onclick="setTab('slideshows')">Slideshows</button>
    </div>
    <span class="stats" id="stats"></span>
    <button class="btn-approve" onclick="approveAll()">Select All</button>
    <button class="btn-post" id="postBtn" onclick="postApproved()" disabled>Post Approved</button>
  </div>
</header>

<div class="filters" id="filters"></div>

<div class="grid" id="grid"></div>

<div class="empty" id="empty" style="display:none">
  <h2>No videos yet</h2>
  <p>Run <code>npm run generate</code> or <code>npm run test</code> to create videos</p>
</div>

<div class="toast" id="toast"></div>

<script>
let videos = [];
let slideshows = [];
let activeTab = 'videos';   // 'videos' | 'slideshows'
let activeFilter = 'all';

// ── Tab switching ─────────────────────────────────────────────────────────
function setTab(tab) {
  activeTab = tab;
  document.getElementById('tab-videos').classList.toggle('active', tab === 'videos');
  document.getElementById('tab-slideshows').classList.toggle('active', tab === 'slideshows');
  activeFilter = 'all';
  loadCurrentTab();
}

async function loadCurrentTab() {
  if (activeTab === 'videos') {
    const res = await fetch('/api/videos');
    videos = await res.json();
  } else {
    const res = await fetch('/api/slideshows');
    slideshows = await res.json();
  }
  renderFilters();
  renderGrid();
  updateStats();
}

// ── Filters ───────────────────────────────────────────────────────────────
function currentItems() { return activeTab === 'videos' ? videos : slideshows; }

function renderFilters() {
  const skillSet = [...new Set(currentItems().map(x => x.skill))].sort();
  const filtersEl = document.getElementById('filters');
  filtersEl.innerHTML =
    '<button class="filter-btn ' + (activeFilter === 'all' ? 'active' : '') + '" onclick="setFilter(\\'all\\')">All</button>' +
    skillSet.map(s =>
      '<button class="filter-btn ' + (activeFilter === s ? 'active' : '') + '" onclick="setFilter(\\'' + s + '\\')">' + s + '</button>'
    ).join('');
}

function setFilter(skill) {
  activeFilter = skill;
  renderFilters();
  renderGrid();
}

// ── Grid rendering ────────────────────────────────────────────────────────
function renderGrid() {
  const gridEl = document.getElementById('grid');
  const emptyEl = document.getElementById('empty');
  const items = currentItems();
  const filtered = activeFilter === 'all' ? items : items.filter(x => x.skill === activeFilter);

  if (filtered.length === 0) {
    gridEl.innerHTML = '';
    emptyEl.style.display = 'block';
    emptyEl.innerHTML = activeTab === 'videos'
      ? '<h2>No videos yet</h2><p>Run <code>npm run test</code> to create videos</p>'
      : '<h2>No slideshows yet</h2><p>Run <code>npm run slideshow</code> to create slideshows</p>';
    return;
  }

  emptyEl.style.display = 'none';
  gridEl.innerHTML = filtered.map(x =>
    activeTab === 'videos' ? renderVideoCard(x) : renderSlideshowCard(x)
  ).join('');
}

function renderVideoCard(v) {
  const cardClass = v.status !== 'pending' ? v.status : (v.approved ? 'approved' : '');
  return '<div class="card ' + cardClass + '" id="card-' + v.id + '">' +
    '<video controls preload="auto" src="' + v.videoUrl + '"></video>' +
    '<div class="card-body">' +
      '<div class="card-meta">' +
        '<span class="badge badge-skill">' + v.skill + '</span>' +
        '<span class="badge badge-template">' + v.templateId + '</span>' +
        '<div class="status-dot ' + v.status + '" title="' + v.status + '"></div>' +
      '</div>' +
      '<div class="caption">' + escapeHtml(v.caption || '') + '</div>' +
    '</div>' +
    '<div class="card-actions">' +
      '<button class="btn-toggle' + (v.approved ? ' on' : '') + '" onclick="toggleApprove(\\'' + v.id + '\\')">' +
        (v.approved ? 'Approved' : 'Approve') +
      '</button>' +
    '</div>' +
  '</div>';
}

function renderSlideshowCard(s) {
  const cardClass = s.status !== 'pending' ? s.status : (s.approved ? 'approved' : '');
  const slideImgs = s.slideUrls.map((url, i) =>
    '<img class="carousel-slide" src="' + url + '" alt="slide ' + (i + 1) + '">'
  ).join('');
  const dots = s.slideUrls.map((_, i) =>
    '<button class="carousel-dot' + (i === 0 ? ' active' : '') + '" onclick="goToSlide(\\'' + s.id + '\\',' + i + ')"></button>'
  ).join('');
  const caption = s.caption || s.cover?.title || '';

  return '<div class="card ' + cardClass + '" id="card-' + s.id + '" data-slide-idx="0">' +
    '<div class="carousel">' +
      '<div class="carousel-track" id="track-' + s.id + '">' + slideImgs + '</div>' +
      '<button class="carousel-nav prev" onclick="prevSlide(\\'' + s.id + '\\')">&#9664;</button>' +
      '<button class="carousel-nav next" onclick="nextSlide(\\'' + s.id + '\\')">&#9654;</button>' +
      '<div class="carousel-dots" id="dots-' + s.id + '">' + dots + '</div>' +
    '</div>' +
    '<div class="card-body">' +
      '<div class="card-meta">' +
        '<span class="badge badge-skill">' + s.skill + '</span>' +
        '<span class="badge badge-template">' + (s.templateId || 'slideshow') + '</span>' +
        '<div class="status-dot ' + s.status + '" title="' + s.status + '"></div>' +
      '</div>' +
      '<div class="caption">' + escapeHtml(caption) + '</div>' +
    '</div>' +
    '<div class="card-actions">' +
      '<button class="btn-toggle' + (s.approved ? ' on' : '') + '" onclick="toggleApprove(\\'' + s.id + '\\')">' +
        (s.approved ? 'Approved' : 'Approve') +
      '</button>' +
    '</div>' +
  '</div>';
}

// ── Carousel navigation ───────────────────────────────────────────────────
function goToSlide(id, idx) {
  const card = document.getElementById('card-' + id);
  const track = document.getElementById('track-' + id);
  const dots = document.getElementById('dots-' + id);
  if (!card || !track) return;
  const total = track.children.length;
  const clamped = Math.max(0, Math.min(total - 1, idx));
  card.dataset.slideIdx = String(clamped);
  track.style.transform = 'translateX(-' + (clamped * 100) + '%)';
  if (dots) {
    [...dots.children].forEach((d, i) => d.classList.toggle('active', i === clamped));
  }
}

function nextSlide(id) {
  const card = document.getElementById('card-' + id);
  if (!card) return;
  goToSlide(id, parseInt(card.dataset.slideIdx || '0', 10) + 1);
}

function prevSlide(id) {
  const card = document.getElementById('card-' + id);
  if (!card) return;
  goToSlide(id, parseInt(card.dataset.slideIdx || '0', 10) - 1);
}

// ── Stats + actions ───────────────────────────────────────────────────────
function updateStats() {
  const items = currentItems();
  const approved = items.filter(x => x.approved).length;
  const posted = items.filter(x => x.status === 'posted').length;
  const label = activeTab === 'videos' ? 'videos' : 'slideshows';
  document.getElementById('stats').innerHTML =
    '<b>' + items.length + '</b> ' + label + ' &middot; <b>' + approved + '</b> approved &middot; <b>' + posted + '</b> posted';
  document.getElementById('postBtn').disabled = approved === 0;
}

async function toggleApprove(id) {
  const endpoint = activeTab === 'videos'
    ? '/api/videos/' + id + '/approve'
    : '/api/slideshows/' + id + '/approve';
  await fetch(endpoint, { method: 'POST' });

  const items = currentItems();
  const item = items.find(x => x.id === id);
  if (item) {
    item.approved = !item.approved;
    patchCard(item);
  }
  updateStats();
}

function patchCard(item) {
  const card = document.getElementById('card-' + item.id);
  if (!card) return;
  const cardClass = item.status !== 'pending' ? item.status : (item.approved ? 'approved' : '');
  card.className = 'card ' + cardClass;
  const dot = card.querySelector('.status-dot');
  if (dot) { dot.className = 'status-dot ' + item.status; dot.title = item.status; }
  const btn = card.querySelector('.btn-toggle');
  if (btn) {
    btn.className = 'btn-toggle' + (item.approved ? ' on' : '');
    btn.textContent = item.approved ? 'Approved' : 'Approve';
  }
}

async function approveAll() {
  const endpoint = activeTab === 'videos' ? '/api/videos/approve-all' : '/api/slideshows/approve-all';
  await fetch(endpoint, { method: 'POST' });
  await loadCurrentTab();
}

async function postApproved() {
  const items = currentItems();
  const approved = items.filter(x => x.approved && x.status === 'pending').length;
  if (approved === 0) return;
  const label = activeTab === 'videos' ? 'videos to Facebook + Instagram' : 'slideshows to Instagram';
  if (!confirm('Post ' + approved + ' ' + label + '?')) return;

  const endpoint = activeTab === 'videos' ? '/api/post' : '/api/slideshows/post';
  const res = await fetch(endpoint, { method: 'POST' });
  const data = await res.json();
  showToast(data.message);

  const poll = setInterval(async () => {
    const fresh = await (activeTab === 'videos'
      ? fetch('/api/videos').then(r => r.json())
      : fetch('/api/slideshows').then(r => r.json()));
    if (activeTab === 'videos') videos = fresh; else slideshows = fresh;
    currentItems().forEach(patchCard);
    updateStats();
    if (!currentItems().some(x => x.status === 'posting')) clearInterval(poll);
  }, 2000);
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3000);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str || '');
  return div.innerHTML;
}

loadCurrentTab();
</script>
</body>
</html>`;

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  log.info('Preview dashboard running at http://localhost:' + PORT);
});
