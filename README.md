# YT Channel Scraper

Free, unlimited YouTube creator discovery and outreach web app powered by direct YouTube endpoints (`youtubei/v1/search`, `ytInitialData`, `/about`, and YouTube RSS feeds) with live Server-Sent Events (SSE) streaming.

## Features
- **Search Modes:** Channel Search, Video Topic Search, or Both (Combined)
- **Live SSE Streaming:** Auto-paginates all available YouTube result pages with instant subscriber pre-filtering and a **Stop Search** control
- **Channel Enrichment:** Subscriber count, Average Views per video, Long-Form vs. Shorts-Heavy vs. Mixed format detection, Country, Channel Creation Date, and 60-day upload count
- **Contact & Outreach:** Extracts public emails (YouTube Bio + Website `/contact` fallback) and social media links, with 1-click **Copy**, **Copy Pitch** (`Pitch Template` modal), **Already Exported** memory (`localStorage`), and **Export CSV**

## Local Development

```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Deploy Free on Render (`yt-channel-finder.onrender.com`)

1. Push this repository to GitHub (`.env` and `node_modules` are ignored by `.gitignore`).
2. Log in to [Render](https://render.com) → **New +** → **Blueprint** (or **Web Service**), connect your GitHub repository, and deploy. Render automatically picks up `render.yaml` (`plan: free`, `healthCheckPath: /api/health`).
