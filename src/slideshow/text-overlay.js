import sharp from 'sharp';
import opentype from 'opentype.js';
import { join } from 'path';
import { paths } from '../utils/config.js';

const FONT_PATH = join(paths.root, 'brand', 'TikTok_Sans', 'static', 'TikTokSans-Bold.ttf');

// Load the font synchronously at module init so we can use it everywhere
const font = opentype.loadSync(FONT_PATH);

// Instagram carousel format: 4:5 portrait (1080x1350)
const FRAME_W = 1080;
const FRAME_H = 1350;

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Measure the actual rendered width of text at a given fontSize
function measureText(text, fontSize) {
  return font.getAdvanceWidth(text, fontSize);
}

// Convert a text line to SVG path data. Returns { pathData, width }.
// Path is positioned at (x, y) where y is the baseline.
function textToPath(text, x, y, fontSize) {
  const path = font.getPath(text, x, y, fontSize);
  return {
    pathData: path.toPathData(2),
    width: font.getAdvanceWidth(text, fontSize),
  };
}

/**
 * Render a set of text blocks as a full-frame transparent PNG.
 * Each block = stacked lines, each line = rounded pill behind a text path.
 *
 * @param {Object[]} blocks - array of { lines, fontSize, y, color, bgColor, radius, padX, padY }
 * @returns {Promise<Buffer>} PNG (1080x1920, RGBA transparent)
 */
export async function renderTextOverlayPNG(blocks) {
  const svgElements = [];

  for (const block of blocks) {
    const {
      lines, fontSize, y,
      color = '#000000',
      bgColor = '#ffffff',
      radius = Math.round(fontSize * 0.2),
      padX = Math.round(fontSize * 0.38),
      padY = Math.round(fontSize * 0.15),
    } = block;

    // Font metrics scaled to fontSize — ascender = space above baseline,
    // descender = space below baseline (for letters like p, g, y)
    const ascenderPx = (font.ascender / font.unitsPerEm) * fontSize;
    const descenderPx = Math.abs(font.descender / font.unitsPerEm) * fontSize;
    const glyphHeight = ascenderPx + descenderPx;

    // Pill must be tall enough to fit both ascender AND descender with padding.
    const pillH = Math.round(glyphHeight + 2 * padY);

    // Overlap consecutive pills by ~one corner radius so rounded corners
    // blend seamlessly (fully opaque pills = invisible overlap).
    const overlap = Math.round(radius * 1.1);
    const stackOffset = pillH - overlap;

    lines.forEach((line, i) => {
      if (!line || !line.trim()) return;

      const textW = measureText(line, fontSize);
      const boxW = Math.ceil(textW + 2 * padX);
      const boxX = Math.round((FRAME_W - boxW) / 2);
      const boxY = y + i * stackOffset;

      // Baseline sits one padY + ascenderPx below the top of the pill.
      // Top of ascender hits the top padding, bottom of descender hits
      // the bottom padding. Nothing gets clipped.
      const baselineY = Math.round(boxY + padY + ascenderPx);
      const textX = Math.round((FRAME_W - textW) / 2);

      const { pathData } = textToPath(line, textX, baselineY, fontSize);

      svgElements.push(
        `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${pillH}" rx="${radius}" ry="${radius}" fill="${bgColor}"/>`
      );
      svgElements.push(
        `<path d="${pathData}" fill="${color}"/>`
      );
    });
  }

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME_W}" height="${FRAME_H}">
  ${svgElements.join('\n  ')}
</svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
