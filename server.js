require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const { streamChannelSearch, getExpandedQueries } = require('./src/youtubeScraper');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: 'direct-youtube'
  });
});

app.get('/api/suggestions', async (req, res) => {
  const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
  if (!query) {
    return res.status(400).json({ error: 'Query is required', queries: [] });
  }
  try {
    const queries = await getExpandedQueries(query, req.query.country);
    return res.json({ queries });
  } catch {
    return res.json({ queries: [query] });
  }
});

app.get('/api/scrape/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  const abortController = new AbortController();
  let streamClosed = false;

  // Keep SSE stream alive through cloud reverse proxies (Render, Cloudflare, etc.)
  const heartbeat = setInterval(() => {
    if (!streamClosed && !res.writableEnded) {
      res.write(': keep-alive\n\n');
    }
  }, 10000);

  res.on('close', () => {
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      streamClosed = true;
      abortController.abort();
    }
  });

  const sendEvent = (event, data) => {
    if (streamClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await streamChannelSearch(
      {
        query: req.query.query,
        minSubs: req.query.minSubs,
        maxSubs: req.query.maxSubs,
        country: req.query.country,
        minVideos2Months: req.query.minVideos2Months,
        hasEmail: req.query.hasEmail === 'true',
        hasSocial: req.query.hasSocial === 'true',
        createdFrom: req.query.createdFrom,
        createdTo: req.query.createdTo,
        searchMode: req.query.searchMode,
        includeUnknownCountry: req.query.includeUnknownCountry === 'true'
      },
      {
        onStatus: (status) => sendEvent('status', status),
        onChannel: (channel) => sendEvent('channel', channel),
        onDone: (summary) => sendEvent('done', summary)
      },
      abortController.signal
    );
  } catch (err) {
    if (err?.name !== 'AbortError' && !abortController.signal.aborted) {
      sendEvent('scrape_error', {
        message: err.message || 'Failed to scrape YouTube search results.'
      });
    }
  } finally {
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Direct YouTube Channel Scraper running on http://0.0.0.0:${PORT}`);
});
