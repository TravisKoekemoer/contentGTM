# Brand Assets

Drop your TeachMe.to brand files in this folder:

- `logo-white.png` — white logo on transparent background (for overlay on dark scenes)
- `logo-dark.png` — dark logo on transparent background (for overlay on light scenes, optional)
- `logo-mark.png` — just the "M" icon on transparent, optional
- `brand.json` — brand colors and metadata (see below)

## brand.json format

```json
{
  "primary": "#0B1B32",
  "accent": "#7c5cfc",
  "wordmark": "TeachMe.To"
}
```

The slideshow pipeline reads from this folder at runtime to composite the logo
onto the CTA slide and match text accents to the brand palette.
