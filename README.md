# ContentGTM

> Fully automated short-form video and slideshow content pipeline. Generates, brands, and publishes 200+ unique posts per month across TikTok, Instagram Reels, Facebook Reels, and YouTube Shorts.

Built solo to replace what an external content agency would charge $5,000 to $15,000 per month for. Total infrastructure cost: roughly $30 per month plus API usage.

---

## What it does

One command writes scripts, generates AI footage and imagery, synthesizes voiceovers, composites finished videos and image carousels, runs them through a local approval dashboard, and auto-publishes the approved batch to four platforms with full UTM attribution back to the originating post.

Built originally for [TeachMe.to](https://teachme.to) to drive lesson bookings across 15 sports and skill verticals.


## Why it exists

Short-form distribution is a volume game. A traditional content team produces 5 to 20 videos per month after a heavy creative process. To compete on the For You feed, you need 5 to 20 *per day*, every day, across multiple platforms. That's only achievable if the entire content pipeline runs as software.

This project is the streamer-and-clipper model rebuilt as code: the script is the prompt, the editor is FFmpeg, the publisher is the platform APIs.


## Architecture

```
                  ┌─────────────────────────────────────────────┐
                  │                CONFIG                       │
                  │  15 skills × 10 video templates ×           │
                  │            10 slideshow templates           │
                  └────────────────────┬────────────────────────┘
                                       │
        ┌──────────────────────────────┴───────────────────────────┐
        │                                                          │
        ▼                                                          ▼
┌────────────────┐                                       ┌────────────────┐
│  VIDEO PATH    │                                       │ SLIDESHOW PATH │
│                │                                       │                │
│  1. Script     │                                       │  1. Script     │
│     (GPT-5)    │                                       │     (GPT-5)    │
│       │        │                                       │       │        │
│       ▼        │                                       │       ▼        │
│  2. Voiceover  │                                       │  2. UGC photos │
│   (ElevenLabs) │                                       │   (gpt-image)  │
│       │        │                                       │       │        │
│       ▼        │                                       │       ▼        │
│  3. Whisper    │                                       │  3. Text       │
│   transcript   │                                       │     overlay    │
│       │        │                                       │     (sharp)    │
│       ▼        │                                       │       │        │
│  4. Comic-     │                                       │       ▼        │
│   panel images │                                       │  4. Slide      │
│   (gpt-image)  │                                       │     manifest   │
│       │        │                                       │                │
│       ▼        │                                       │                │
│  5. Assembly   │                                       │                │
│     (FFmpeg)   │                                       │                │
│                │                                       │                │
└────────┬───────┘                                       └────────┬───────┘
         │                                                        │
         └────────────────────────────┬───────────────────────────┘
                                      │
                                      ▼
                          ┌───────────────────────┐
                          │   PREVIEW DASHBOARD   │
                          │  (Express, localhost) │
                          │  Approve / reject     │
                          └───────────┬───────────┘
                                      │
                                      ▼
                          ┌───────────────────────┐
                          │     BUFFER API        │
                          │                       │
                          │  TikTok · Instagram   │
                          │  Facebook · YouTube   │
                          └───────────────────────┘
```


## Features

### Content generation
- **GPT-5 scripts** — hook, body, CTA, plus per-panel image prompts. Trend- and season-aware.
- **10 video templates** rotated across 15 skills (150 unique combinations)
- **10 slideshow templates** with cover, items, and CTA slides (150 unique combinations)
- **Per-skill voice casting** via ElevenLabs Pro (different voice for each skill)
- **Word-level Whisper transcripts** for exact caption timing

### Visual styling
- **Videos** use a modern comic-book panel style — bold ink outlines, flat colors, cinematic framing
- **Slideshows** use an authentic UGC iPhone-photo style — natural daylight, candid framing, no studio polish
- **Static centered captions** in TikTok Sans, modeled on the highest-performing viral format
- **Brand-consistent imagery** — TeachMe.to logo, wordmark, and color palette automatically integrated into every generated frame

### Posting
- **Buffer integration** unifies posting to TikTok, Instagram, Facebook, and YouTube Shorts
- **Native swipable carousels** on TikTok and Instagram, not video-slideshow workarounds
- **UTM attribution** (`utm_source=trav`) on every outbound link, closing the loop between posts and bookings
- **Per-platform captions** with skill-specific emoji clusters and hashtag rotation

### Quality control
- **Local Express preview dashboard** at `http://localhost:3000` — watch every video, view every slide, read every caption, approve before publishing
- **Range-request video streaming** for smooth scrubbing
- **One-click approve-all or per-item approval**


## Tech stack

| Layer                  | Tool                                                         |
| ---------------------- | ------------------------------------------------------------ |
| Runtime                | Node.js (ES modules)                                         |
| Web framework          | Express                                                      |
| Script generation      | OpenAI GPT-5                                                 |
| Voiceover              | ElevenLabs Pro (per-skill voice casting)                     |
| Transcription          | OpenAI Whisper (word-level timestamps)                       |
| AI images              | OpenAI gpt-image (comic panels and UGC photos)               |
| Video compositing      | FFmpeg via fluent-ffmpeg                                     |
| Image compositing      | sharp + opentype.js                                          |
| Multi-platform posting | Buffer API                                                   |
| Attribution            | UTM tagging on outbound links                                |


## Project structure

```
contentgtm/
├── config/
│   ├── skills.json              # 15 skills, 10 video templates, traits, Pexels queries
│   ├── slideshow-templates.json # 10 slideshow templates
│   └── posting.json             # Hashtag rotation, posting windows, emoji clusters
├── src/
│   ├── orchestrator.js          # Video pipeline entry point
│   ├── scripts/generate.js      # GPT-5 script + panel-prompt generation
│   ├── voiceover/
│   │   ├── generate.js          # ElevenLabs synthesis + segment timing
│   │   └── transcribe.js        # Whisper word-level timestamps
│   ├── video/panels.js          # AI-generated comic panels → background video
│   ├── assembly/assemble.js     # FFmpeg compositing with synced captions
│   ├── slideshow/
│   │   ├── orchestrator.js      # Slideshow pipeline entry point
│   │   ├── generate-script.js   # GPT-5 slideshow script
│   │   ├── generate-images.js   # UGC-style image generation
│   │   ├── render.js            # Multi-slide composition
│   │   └── text-overlay.js      # sharp + opentype text rendering
│   ├── posting/
│   │   ├── buffer.js            # Multi-platform posting via Buffer
│   │   └── caption.js           # Per-format caption builders
│   ├── preview/server.js        # Local approval dashboard (Express)
│   └── utils/
│       ├── config.js            # Env + JSON config loader
│       ├── logger.js            # File + console logging
│       └── ...
└── output/                      # Generated content (gitignored)
    ├── scripts/
    ├── voiceovers/
    ├── videos/
    ├── finals/
    ├── slideshows/
    └── logs/
```


## Getting started

### Prerequisites

- Node.js 18 or later
- FFmpeg installed and available on PATH
- API keys for OpenAI, ElevenLabs, and Buffer

### Install

```bash
git clone https://github.com/TravisKoekemoer/contentGTM.git
cd contentGTM
npm install
```

### Configure

Copy `.env.example` to `.env` and fill in:

```bash
# Core APIs
OPENAI_API_KEY=
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=

# Multi-platform posting via Buffer
BUFFER_ACCESS_TOKEN=
BUFFER_INSTAGRAM_CHANNEL_ID=
BUFFER_FACEBOOK_CHANNEL_ID=
BUFFER_TIKTOK_CHANNEL_ID=
BUFFER_YOUTUBE_CHANNEL_ID=

# Batch and attribution
VIDEOS_PER_BATCH=200
UTM_SOURCE=trav
```


## Usage

### Generate a quick test video

```bash
npm run test
```

Produces a single video using the locked test configuration (handy when iterating on prompt or rendering tweaks).

### Generate a full video batch

```bash
npm run generate
```

Runs all four stages of the video pipeline (script, voiceover, panel generation, assembly) for the batch size set in `VIDEOS_PER_BATCH`.

### Generate a slideshow batch

```bash
npm run slideshow
```

Runs the slideshow pipeline (script, UGC image generation, slide rendering).

### Review and approve

```bash
npm run preview
```

Opens the approval dashboard at `http://localhost:3000`. Watch each video, swipe each carousel, read each caption, and approve individually or in bulk before anything publishes.

### Post approved content

Approved items publish directly from the dashboard via Buffer, or trigger via:

```bash
npm run post
```

### One-command full pipeline

```bash
npm run pipeline
```

Generate plus post in a single run.


## Templates

### Video templates (10)

| ID                     | Format                                                     |
| ---------------------- | ---------------------------------------------------------- |
| `signs_perfect`        | 3 signs {skill} is perfect for you                         |
| `first_lesson`         | What your first {skill} lesson actually looks like         |
| `best_for_trait`       | The best sport for {trait}                                 |
| `stop_sleeping`        | Stop sleeping on {skill}                                   |
| `beginner_vs_6mo`      | {skill} beginner vs 6 months                               |
| `quick_tips`           | 3 things every beginner {skill} player gets wrong          |
| `pov_first_lesson`     | POV: you finally booked your first {skill} lesson          |
| `thirty_day_storytime` | I tried {skill} for 30 days. Here's what happened          |
| `nobody_tells_you`     | Nobody tells {skill} beginners this                        |
| `stages_of_beginner`   | The 5 stages of every {skill} beginner                     |

### Slideshow templates (10)

| ID                | Format                              |
| ----------------- | ----------------------------------- |
| `tips`            | Beginner tips                       |
| `mistakes`        | Beginner mistakes                   |
| `signs`           | Signs it's perfect for you          |
| `myths`           | Myths debunked                      |
| `why_lessons`     | Why you need a coach                |
| `quick_wins`      | Quick wins for beginners            |
| `hidden_truths`   | What no one tells you               |
| `stages`          | Stages of every beginner            |
| `dont_waste_money`| Don't waste money on                |
| `insider_things`  | Things only {skill} players understand |

### Skills (15)

Baseball, Basketball, Boxing, Dance, Football, Golf, Guitar, Piano, Pickleball, Singing, Soccer, Surfing, Tennis, Violin, Yoga.

Total unique content combinations: **300** (150 video + 150 slideshow).


## Pipeline stages explained

### Video pipeline

1. **Script generation** — GPT-5 produces a 70-90 word script (hook + body + CTA) plus a per-segment image prompt for each comic panel. Trend-aware via current date and seasonal context.
2. **Voiceover synthesis** — ElevenLabs converts the script to MP3 using a skill-specific voice. Returns full duration plus per-segment timing.
3. **Word-level transcription** — Whisper transcribes the generated audio to get exact word-level timestamps, used to perfectly sync captions to speech.
4. **Comic panel generation** — gpt-image generates one comic-book-style panel per voiceover segment (hook, each body point, CTA). Panels are stitched into a slideshow-style background video.
5. **Assembly** — FFmpeg composites the panel video, voiceover, and on-screen text. Captions are static, centered, and styled in TikTok Sans for maximum legibility.

### Slideshow pipeline

1. **Script generation** — GPT-5 produces a cover slide, three to five item slides, and a CTA slide, each with its own image prompt and copy.
2. **Image generation** — gpt-image generates one UGC-style iPhone photo per slide using authentic-feeling phone-camera prompts (no cinematic / studio language).
3. **Text rendering** — sharp + opentype.js composites the headline, clarifier, and number onto each image with full brand styling.
4. **Manifest output** — slides are written to disk along with a manifest JSON for the preview dashboard and posting modules.

### Posting

All approved content publishes through Buffer, which abstracts the four target platforms (TikTok, Instagram, Facebook, YouTube Shorts) behind a single API. Captions are platform-aware and tagged with `utm_source` so every booking can be traced back to the originating post.


## Cost breakdown

Per-month operational cost at the current configuration:

| Service                | Cost      |
| ---------------------- | --------- |
| OpenAI (scripts + images + Whisper) | ~$15 |
| Sora 2 video footage (optional)     | usage-based |
| ElevenLabs Pro                      | $99      |
| Pexels (free tier)                  | $0       |
| Buffer (Essentials)                 | $6       |
| FFmpeg + sharp                      | free     |
| **Total fixed cost**                | **~$120/mo** |

For reference, a content agency producing equivalent output charges between $5,000 and $15,000 per month. This pipeline replaces that operational spend while scaling output volume far beyond what an agency would deliver.


## Roadmap

Items pitched for v2 but not yet implemented in this version of the codebase:

- AI-generated video footage via Sora 2 (replacing comic panels with realistic clips on a per-script basis)
- Native TikTok photo slideshow posting (currently posted as video carousels via Buffer)
- A/B testing infrastructure with paid amplification of top performers
- Real-time trending format ingestion to keep scripts native to whatever is viral that week


## Author

Built by **Travis Koekemoer** as a GTM engineering project for TeachMe.to.
[LinkedIn](https://www.linkedin.com/in/traviskoekemoer)


## License

This repository is provided for portfolio and reference purposes. Use at your own discretion.
