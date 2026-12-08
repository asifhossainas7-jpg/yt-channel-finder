const { XMLParser } = require('fast-xml-parser');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YOUTUBE_CONSENT_COOKIE = 'SOCS=CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiA_LyaBg';
const CHANNEL_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const ENRICH_CONCURRENCY = 6;
const BATCH_DELAY_MS = 80;
const PAGE_DELAY_MS = 100;

const channelDetailsCache = new Map();
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_'
});

const COUNTRY_ALIASES = {
  US: ['us', 'usa', 'united states', 'united states of america'],
  UK: ['uk', 'gb', 'great britain', 'united kingdom'],
  GB: ['uk', 'gb', 'great britain', 'united kingdom'],
  CA: ['ca', 'can', 'canada'],
  AU: ['au', 'aus', 'australia'],
  IN: ['in', 'ind', 'india'],
  DE: ['de', 'deu', 'germany'],
  BD: ['bd', 'bgd', 'bangladesh'],
  FR: ['fr', 'fra', 'france'],
  BR: ['br', 'bra', 'brazil'],
  JP: ['jp', 'jpn', 'japan'],
  KR: ['kr', 'kor', 'south korea', 'korea'],
  NL: ['nl', 'nld', 'netherlands'],
  ES: ['es', 'esp', 'spain'],
  IT: ['it', 'ita', 'italy'],
  SE: ['se', 'swe', 'sweden'],
  SG: ['sg', 'sgp', 'singapore'],
  AE: ['ae', 'are', 'united arab emirates', 'uae'],
  PK: ['pk', 'pak', 'pakistan'],
  ID: ['id', 'idn', 'indonesia'],
  PH: ['ph', 'phl', 'philippines'],
  NG: ['ng', 'nga', 'nigeria'],
  MX: ['mx', 'mex', 'mexico'],
  NZ: ['nz', 'nzl', 'new zealand'],
  IE: ['ie', 'irl', 'ireland']
};

function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new DOMException('Aborted', 'AbortError'));
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithBackoff(url, options = {}, signal, maxRetries = 3) {
  let attempt = 0;
  while (true) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000);

    let res;
    try {
      res = await fetch(url, {
        ...options,
        signal: combinedSignal
      });
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(800 * Math.pow(2, attempt - 1), signal);
        continue;
      }
      throw err;
    }

    if ((res.status === 429 || res.status === 503) && attempt < maxRetries) {
      attempt += 1;
      const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10);
      const backoffMs = retryAfter > 0 ? retryAfter * 1000 : 1200 * Math.pow(2, attempt - 1);
      await sleep(backoffMs, signal);
      continue;
    }

    return res;
  }
}

function parseSubscriberCount(text) {
  if (typeof text === 'number' && Number.isFinite(text)) return text;
  if (!text || typeof text !== 'string') return null;

  const trimmed = text.trim();
  // YouTube often puts the @handle in subscriberCountText; ignore handles
  if (!trimmed || trimmed.startsWith('@')) return null;
  if (/no subscribers/i.test(trimmed)) return 0;

  const cleaned = trimmed.replace(/,/g, '');
  const match = cleaned.match(/^([\d.]+)\s*([KMB])?(?:\s+subscribers?)?$/i);
  if (!match) return null;

  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;

  const suffix = (match[2] || '').toUpperCase();
  if (suffix === 'K') return Math.round(num * 1e3);
  if (suffix === 'M') return Math.round(num * 1e6);
  if (suffix === 'B') return Math.round(num * 1e9);
  return Math.round(num);
}

function parseGeneralCount(text) {
  if (typeof text === 'number' && Number.isFinite(text)) return text;
  if (!text || typeof text !== 'string') return null;
  const cleaned = text.replace(/,/g, '').trim();
  const match = cleaned.match(/([\d.]+)\s*([KMB])?/i);
  if (!match) return null;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;
  const suffix = (match[2] || '').toUpperCase();
  if (suffix === 'K') return Math.round(num * 1e3);
  if (suffix === 'M') return Math.round(num * 1e6);
  if (suffix === 'B') return Math.round(num * 1e9);
  return Math.round(num);
}

function toRegionParam(selectedCountry) {
  if (!selectedCountry || selectedCountry === 'ALL') return null;
  const upper = selectedCountry.trim().toUpperCase();
  if (upper === 'UK') return 'GB';
  if (/^[A-Z]{2}$/.test(upper)) return upper;
  return null;
}

function matchesCountry(channelCountry, selectedCountry, includeUnknownCountry = false) {
  if (!selectedCountry || selectedCountry === 'ALL') return true;
  if (!channelCountry || typeof channelCountry !== 'string') return Boolean(includeUnknownCountry);

  const actual = channelCountry.trim().toLowerCase();
  const target = selectedCountry.trim().toUpperCase();
  const aliases = COUNTRY_ALIASES[target];
  if (aliases) {
    return aliases.includes(actual);
  }
  return actual === target.toLowerCase();
}

function normalizeThumbnailUrl(url) {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('//')) return `https:${url}`;
  return url;
}

function extractText(field) {
  if (!field) return '';
  if (typeof field === 'string') return field;
  if (typeof field.simpleText === 'string') return field.simpleText;
  if (typeof field.content === 'string') return field.content;
  if (Array.isArray(field.runs)) {
    return field.runs.map((r) => r.text || '').join('');
  }
  return '';
}

function cleanExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim().replace(/[).,;'">\]]+$/, '');
  if (!candidate) return null;

  if (candidate.startsWith('/redirect')) {
    candidate = `https://www.youtube.com${candidate}`;
  } else if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    let parsed = new URL(candidate);
    if (
      /(^|\.)youtube\.com$/i.test(parsed.hostname) &&
      parsed.pathname === '/redirect' &&
      parsed.searchParams.get('q')
    ) {
      const target = parsed.searchParams.get('q').trim();
      const targetUrl = /^https?:\/\//i.test(target) ? target : `https://${target}`;
      parsed = new URL(targetUrl);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function detectPlatform(urlString, titleHint = '') {
  try {
    const host = new URL(urlString).hostname.toLowerCase().replace(/^(www|m)\./, '');
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'Instagram';
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'TikTok';
    if (host === 'twitter.com' || host === 'x.com' || host.endsWith('.twitter.com')) return 'X / Twitter';
    if (host === 'facebook.com' || host === 'fb.com' || host === 'fb.me' || host.endsWith('.facebook.com')) return 'Facebook';
    if (host === 'linkedin.com' || host === 'lnkd.in' || host.endsWith('.linkedin.com')) return 'LinkedIn';
    if (host === 'discord.gg' || host === 'discord.com' || host === 'discordapp.com') return 'Discord';
    if (host === 'twitch.tv' || host.endsWith('.twitch.tv')) return 'Twitch';
    if (host === 'linktr.ee' || host === 'tr.ee') return 'Linktree';
    if (host === 'beacons.ai') return 'Beacons';
    if (host === 'stan.store') return 'Stan Store';
    if (host === 'threads.net') return 'Threads';
    if (host === 'github.com' || host.endsWith('.github.com')) return 'GitHub';
    if (host === 'patreon.com' || host.endsWith('.patreon.com')) return 'Patreon';
    if (host === 'substack.com' || host.endsWith('.substack.com')) return 'Substack';
    if (host === 'snapchat.com' || host.endsWith('.snapchat.com')) return 'Snapchat';
    if (host === 'pinterest.com' || host === 'pin.it' || host.endsWith('.pinterest.com')) return 'Pinterest';
    if (host === 't.me' || host === 'telegram.me') return 'Telegram';
    if (host === 'wa.me' || host === 'whatsapp.com') return 'WhatsApp';
    if (host === 'spotify.com' || host.endsWith('.spotify.com')) return 'Spotify';
    if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'YouTube';
  } catch {
    // ignore URL parse error
  }

  const hint = String(titleHint || '').trim().toLowerCase();
  if (hint.includes('instagram')) return 'Instagram';
  if (hint.includes('tiktok')) return 'TikTok';
  if (hint.includes('twitter') || hint === 'x') return 'X / Twitter';
  if (hint.includes('facebook')) return 'Facebook';
  if (hint.includes('linkedin')) return 'LinkedIn';
  if (hint.includes('discord')) return 'Discord';
  if (hint.includes('twitch')) return 'Twitch';
  if (hint.includes('linktree')) return 'Linktree';
  return 'Website';
}

function buildUrlDedupeKey(urlString) {
  try {
    const u = new URL(urlString);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '');
    return `${host}${path}${u.search}`.toLowerCase();
  } catch {
    return urlString.toLowerCase();
  }
}

function extractSocialLinks(aboutLinks, descriptionText) {
  const results = [];
  const seen = new Set();

  const addLink = (rawUrl, titleHint = '') => {
    const cleaned = cleanExternalUrl(rawUrl);
    if (!cleaned) return;
    const key = buildUrlDedupeKey(cleaned);
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      platform: detectPlatform(cleaned, titleHint),
      url: cleaned
    });
  };

  if (Array.isArray(aboutLinks)) {
    for (const item of aboutLinks) {
      const vm = item?.channelExternalLinkViewModel;
      if (!vm) continue;
      const titleHint = vm.title?.content || '';
      const cmdRun = vm.link?.commandRuns?.[0]?.onTap?.innertubeCommand;
      const rawUrl =
        cmdRun?.commandMetadata?.webCommandMetadata?.url ||
        cmdRun?.urlEndpoint?.url ||
        vm.link?.content ||
        '';
      addLink(rawUrl, titleHint);
    }
  }

  if (typeof descriptionText === 'string' && descriptionText.trim()) {
    const urlMatches = descriptionText.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
    for (const rawUrl of urlMatches) {
      addLink(rawUrl, '');
    }
  }

  return results;
}

function extractEmails(texts) {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const blockedExt = /\.(png|jpe?g|gif|webp|svg|bmp|ico|css|js|woff2?|ttf|eot)$/i;
  const blockedDomains = /^(example\.com|domain\.com|yourdomain\.com|email\.com|sentry\.io|wixpress\.com|wix\.com|squarespace\.com|wordpress\.com|linktr\.ee|beacons\.ai|stan\.store|w3\.org)$/i;
  const blockedLocals = /^(noreply|no-reply|donotreply|do-not-reply|example|yourname|name|email)$/i;
  const blockedExact = /^test@(test|gmail|mail)\./i;
  const seen = new Set();
  const emails = [];

  for (const text of texts) {
    if (typeof text !== 'string' || !text) continue;
    const matches = text.match(emailRegex) || [];
    for (const raw of matches) {
      const cleaned = raw.replace(/\.+$/, '');
      if (!cleaned || blockedExt.test(cleaned)) continue;
      if (blockedExact.test(cleaned)) continue;
      const [localPart = '', domainPart = ''] = cleaned.split('@');
      if (blockedLocals.test(localPart)) continue;
      if (blockedDomains.test(domainPart) || /wixpress\.com$/i.test(domainPart)) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      emails.push(cleaned);
    }
  }

  return emails;
}

function extractMailtoAndTextEmails(html) {
  if (!html || typeof html !== 'string') return [];
  const candidates = [];
  const mailtoRegex = /mailto:([^"'<>?\s&#]+)/gi;
  let m;
  while ((m = mailtoRegex.exec(html)) !== null) {
    try {
      candidates.push(decodeURIComponent(m[1]));
    } catch {
      candidates.push(m[1]);
    }
  }
  candidates.push(html);
  return extractEmails(candidates);
}

function findContactLinkInHtml(html, baseUrl) {
  if (!html || typeof html !== 'string') return null;
  const linkRegex = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>/gi;
  let m;
  const baseOrigin = new URL(baseUrl).origin;
  while ((m = linkRegex.exec(html)) !== null) {
    const href = m[1].trim();
    if (!/contact/i.test(href)) continue;
    try {
      const resolved = new URL(href, baseUrl);
      if (resolved.origin === baseOrigin && (resolved.protocol === 'http:' || resolved.protocol === 'https:')) {
        return resolved.toString();
      }
    } catch {
      // ignore invalid href
    }
  }
  return null;
}

async function fetchUrlWithTimeout(url, timeoutMs, signal) {
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (signal) signals.push(signal);
  return fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml'
    },
    redirect: 'follow',
    signal: AbortSignal.any(signals)
  });
}

async function fetchWebsiteEmails(websiteUrls, signal) {
  const skipFinalHosts = /(^|\.)(linktr\.ee|tr\.ee|beacons\.ai|stan\.store|instagram\.com|tiktok\.com|facebook\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|youtu\.be)$/i;
  for (const siteUrl of websiteUrls.slice(0, 2)) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      const res = await fetchUrlWithTimeout(siteUrl, 3000, signal);
      if (!res.ok) continue;
      const finalHost = new URL(res.url || siteUrl).hostname.toLowerCase();
      if (skipFinalHosts.test(finalHost)) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!/text\/html|application\/xhtml/i.test(contentType)) continue;
      const html = await res.text();
      const found = extractMailtoAndTextEmails(html);
      if (found.length > 0) return found;

      const contactUrl = findContactLinkInHtml(html, res.url || siteUrl) || new URL('/contact', res.url || siteUrl).toString();
      if (contactUrl && contactUrl !== (res.url || siteUrl)) {
        const contactRes = await fetchUrlWithTimeout(contactUrl, 3000, signal);
        if (contactRes.ok) {
          const contactType = contactRes.headers.get('content-type') || '';
          if (/text\/html|application\/xhtml/i.test(contactType)) {
            const contactHtml = await contactRes.text();
            const contactFound = extractMailtoAndTextEmails(contactHtml);
            if (contactFound.length > 0) return contactFound;
          }
        }
      }
    } catch (err) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      // Ignore unreachable websites / 3s timeouts
    }
  }
  return [];
}

function findObjectByKey(root, targetKey, depth = 0) {
  if (!root || typeof root !== 'object' || depth > 16) return null;
  if (Object.prototype.hasOwnProperty.call(root, targetKey)) {
    return root[targetKey];
  }
  if (Array.isArray(root)) {
    for (const item of root) {
      const found = findObjectByKey(item, targetKey, depth + 1);
      if (found) return found;
    }
  } else {
    for (const key of Object.keys(root)) {
      const found = findObjectByKey(root[key], targetKey, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function parseSearchRenderer(renderer) {
  const channelId = renderer?.channelId;
  if (!channelId) return null;

  const name = extractText(renderer.title) || 'Unknown Channel';
  const rawSubText = extractText(renderer.subscriberCountText);
  const rawVideoText = extractText(renderer.videoCountText);
  const canonicalBase = renderer.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || '';

  // Handle YouTube's channelRenderer layout where subscriberCountText can be "@handle"
  // and videoCountText holds "1.2K subscribers"
  let handle = '';
  if (rawSubText.startsWith('@')) {
    handle = rawSubText;
  } else if (canonicalBase.startsWith('/@')) {
    handle = canonicalBase.slice(1);
  }

  let subscriberCount = parseSubscriberCount(rawSubText);
  let subscriberCountText = subscriberCount !== null ? rawSubText : null;
  if (subscriberCount === null) {
    const parsedFromVideo = parseSubscriberCount(rawVideoText);
    if (parsedFromVideo !== null) {
      subscriberCount = parsedFromVideo;
      subscriberCountText = rawVideoText;
    }
  }

  const thumbs = renderer.thumbnail?.thumbnails || [];
  const avatarUrl = thumbs.length ? normalizeThumbnailUrl(thumbs[thumbs.length - 1]?.url) : null;

  const badges = Array.isArray(renderer.ownerBadges) ? renderer.ownerBadges : [];
  const isVerified = badges.some((b) =>
    /VERIFIED|OFFICIAL_ARTIST/i.test(b?.metadataBadgeRenderer?.style || '')
  );

  const url = handle
    ? `https://www.youtube.com/${handle}`
    : `https://www.youtube.com/channel/${channelId}`;

  return {
    channelId,
    name,
    handle,
    url,
    subscriberCount,
    subscriberCountText,
    avatarUrl,
    isVerified,
    snippetDescription: extractText(renderer.descriptionSnippet),
    fromVideoSearch: false
  };
}

function parseVideoSearchRenderer(renderer) {
  const ownerRun = (renderer?.ownerText?.runs || renderer?.longBylineText?.runs || [])[0];
  const browseEndpoint = ownerRun?.navigationEndpoint?.browseEndpoint;
  const channelId = browseEndpoint?.browseId;
  if (!channelId) return null;

  const name = ownerRun?.text || 'Unknown Channel';
  const canonicalBase = browseEndpoint?.canonicalBaseUrl || '';
  const handle = canonicalBase.startsWith('/@') ? canonicalBase.slice(1) : '';

  const thumbs =
    renderer.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail
      ?.thumbnails || [];
  const avatarUrl = thumbs.length ? normalizeThumbnailUrl(thumbs[thumbs.length - 1]?.url) : null;

  const badges = Array.isArray(renderer.ownerBadges) ? renderer.ownerBadges : [];
  const isVerified = badges.some((b) =>
    /VERIFIED|OFFICIAL_ARTIST/i.test(b?.metadataBadgeRenderer?.style || '')
  );

  const url = handle
    ? `https://www.youtube.com/${handle}`
    : `https://www.youtube.com/channel/${channelId}`;

  return {
    channelId,
    name,
    handle,
    url,
    subscriberCount: null,
    subscriberCountText: null,
    avatarUrl,
    isVerified,
    snippetDescription: '',
    fromVideoSearch: true
  };
}

function extractChannelsAndTokenFromSectionContents(sectionListContents, includeVideoChannels = false) {
  const channels = [];
  let continuationToken = null;

  if (!Array.isArray(sectionListContents)) {
    return { channels, continuationToken };
  }

  for (const section of sectionListContents) {
    if (section?.itemSectionRenderer?.contents) {
      for (const item of section.itemSectionRenderer.contents) {
        if (item?.channelRenderer) {
          const parsed = parseSearchRenderer(item.channelRenderer);
          if (parsed) channels.push(parsed);
        } else if (includeVideoChannels && item?.videoRenderer) {
          const parsed = parseVideoSearchRenderer(item.videoRenderer);
          if (parsed) channels.push(parsed);
        }
      }
    }
    if (section?.continuationItemRenderer) {
      const token =
        section.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
      if (token) continuationToken = token;
    }
  }

  return { channels, continuationToken };
}

function assertNotBlockedByYouTube(res, html) {
  if (res?.url && /consent\.youtube\.com/i.test(res.url)) {
    throw new Error(
      'YouTube returned a consent gate from this server IP. Please retry or check server region.'
    );
  }
  if (typeof html === 'string' && /Sign in to confirm you.?re not a bot/i.test(html)) {
    throw new Error(
      'YouTube temporarily flagged this server IP with a bot check. Please wait a minute and try again.'
    );
  }
}

async function fetchInitialSearch(query, region, searchType, signal) {
  const searchUrl = new URL('https://www.youtube.com/results');
  searchUrl.searchParams.set('search_query', query);
  if (searchType === 'channels') {
    searchUrl.searchParams.set('sp', 'EgIQAg=='); // Channels filter (EgIQAg%3D%3D)
  }
  searchUrl.searchParams.set('hl', 'en');
  if (region) {
    searchUrl.searchParams.set('gl', region);
  }

  const res = await fetchWithBackoff(
    searchUrl.toString(),
    {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml',
        Cookie: YOUTUBE_CONSENT_COOKIE
      }
    },
    signal
  );

  if (!res.ok) {
    throw new Error(`YouTube search returned HTTP ${res.status}`);
  }

  const html = await res.text();
  assertNotBlockedByYouTube(res, html);
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || null;
  const ctxMatch = html.match(/"INNERTUBE_CONTEXT":(\{.*?\}),"INNERTUBE_CONTEXT_CLIENT_NAME"/);
  const initMatch = html.match(/var ytInitialData = (\{.*?\});\s*<\/script>/);

  if (!initMatch) {
    throw new Error('Could not parse YouTube search results (ytInitialData missing).');
  }

  const initData = JSON.parse(initMatch[1]);
  const context = ctxMatch ? JSON.parse(ctxMatch[1]) : null;
  const sectionContents =
    initData?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
      ?.contents || [];

  const { channels, continuationToken } = extractChannelsAndTokenFromSectionContents(
    sectionContents,
    searchType === 'videos'
  );

  return {
    apiKey,
    context,
    channels,
    continuationToken
  };
}

async function fetchNextSearchPage(apiKey, context, continuationToken, includeVideoChannels, signal) {
  const endpoint = `https://www.youtube.com/youtubei/v1/search?key=${encodeURIComponent(apiKey)}&prettyPrint=false`;
  const res = await fetchWithBackoff(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
        Cookie: YOUTUBE_CONSENT_COOKIE
      },
      body: JSON.stringify({
        context,
        continuation: continuationToken
      })
    },
    signal
  );

  if (!res.ok) {
    throw new Error(`YouTube continuation search returned HTTP ${res.status}`);
  }

  const payload = await res.json();
  const commands = Array.isArray(payload.onResponseReceivedCommands)
    ? payload.onResponseReceivedCommands
    : [];

  let continuationItems = [];
  for (const cmd of commands) {
    if (Array.isArray(cmd?.appendContinuationItemsAction?.continuationItems)) {
      continuationItems = continuationItems.concat(
        cmd.appendContinuationItemsAction.continuationItems
      );
    }
  }

  return extractChannelsAndTokenFromSectionContents(continuationItems, includeVideoChannels);
}

function parseJoinedDate(joinedDateText) {
  if (!joinedDateText || typeof joinedDateText !== 'string') return null;
  const cleaned = joinedDateText.replace(/^Joined\s+/i, '').trim();
  if (!cleaned) return null;
  const parsedMs = Date.parse(`${cleaned} UTC`);
  const fallbackMs = Number.isFinite(parsedMs) ? parsedMs : Date.parse(cleaned);
  if (!Number.isFinite(fallbackMs)) return null;
  return new Date(fallbackMs).toISOString().slice(0, 10); // YYYY-MM-DD
}

function matchesCreatedDateRange(joinedDate, createdFrom, createdTo) {
  if (!createdFrom && !createdTo) return true;
  if (!joinedDate) return false;
  if (createdFrom && joinedDate < createdFrom) return false;
  if (createdTo && joinedDate > createdTo) return false;
  return true;
}

function normalizeDateInput(val) {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

async function fetchChannelAbout(channelId, signal) {
  const url = `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/about?hl=en`;
  const res = await fetchWithBackoff(
    url,
    {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml',
        Cookie: YOUTUBE_CONSENT_COOKIE
      }
    },
    signal
  );

  if (!res.ok) {
    throw new Error(`Channel About page returned HTTP ${res.status}`);
  }

  const html = await res.text();
  assertNotBlockedByYouTube(res, html);
  const initMatch = html.match(/var ytInitialData = (\{.*?\});\s*<\/script>/);
  if (!initMatch) {
    return {};
  }

  const initData = JSON.parse(initMatch[1]);
  const aboutVm =
    initData?.onResponseReceivedEndpoints?.[0]?.showEngagementPanelEndpoint?.engagementPanel
      ?.engagementPanelSectionListRenderer?.content?.sectionListRenderer?.contents?.[0]
      ?.itemSectionRenderer?.contents?.[0]?.aboutChannelRenderer?.metadata?.aboutChannelViewModel ||
    findObjectByKey(initData?.onResponseReceivedEndpoints || initData, 'aboutChannelViewModel');
  if (!aboutVm || typeof aboutVm !== 'object') {
    return {};
  }

  let canonicalUrl = aboutVm.canonicalChannelUrl || null;
  if (typeof canonicalUrl === 'string' && canonicalUrl.startsWith('http://')) {
    canonicalUrl = `https://${canonicalUrl.slice(7)}`;
  }

  let handle = '';
  if (typeof canonicalUrl === 'string') {
    const m = canonicalUrl.match(/youtube\.com\/(@[^/?#]+)/i);
    if (m) handle = m[1];
  }

  const viewCountText = aboutVm.viewCountText || null;
  const videoCountText = aboutVm.videoCountText || null;
  const subscriberCountText = aboutVm.subscriberCountText || null;
  const description = typeof aboutVm.description === 'string' ? aboutVm.description.trim() : '';
  const joinedDateText = aboutVm.joinedDateText?.content || null;

  return {
    country: aboutVm.country || null,
    description,
    viewCountText,
    viewCount: parseGeneralCount(viewCountText),
    videoCountText,
    videoCount: parseGeneralCount(videoCountText),
    subscriberCountText,
    subscriberCount: parseSubscriberCount(subscriberCountText),
    joinedDateText,
    joinedDate: parseJoinedDate(joinedDateText),
    canonicalUrl,
    handle,
    aboutLinks: Array.isArray(aboutVm.links) ? aboutVm.links : []
  };
}

async function fetchChannelRssVideos(channelId, signal) {
  const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const res = await fetchWithBackoff(
    rssUrl,
    {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/xml,text/xml'
      }
    },
    signal
  );

  if (!res.ok) {
    return { recentVideos: [], videoDescriptions: [], avgViews: null, contentFormat: 'Unknown' };
  }

  const xml = await res.text();
  if (!xml || !xml.trim()) {
    return { recentVideos: [], videoDescriptions: [], avgViews: null, contentFormat: 'Unknown' };
  }

  const parsed = xmlParser.parse(xml);
  const rawEntries = parsed?.feed?.entry;
  const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];

  const cutoffMs = Date.now() - SIXTY_DAYS_MS;
  const recentVideos = [];
  const videoDescriptions = [];
  const viewSamples = [];
  let shortsCount = 0;
  let longFormCount = 0;

  for (const entry of entries) {
    const mediaGroup = entry?.['media:group'];
    const mediaDesc = mediaGroup?.['media:description'];
    if (typeof mediaDesc === 'string' && mediaDesc.trim()) {
      videoDescriptions.push(mediaDesc);
    }

    const rawViews = mediaGroup?.['media:community']?.['media:statistics']?.['@_views'];
    const parsedViews = rawViews !== undefined && rawViews !== null ? parseInt(String(rawViews), 10) : NaN;
    if (Number.isFinite(parsedViews) && viewSamples.length < 10) {
      viewSamples.push(parsedViews);
    }

    const linkHref =
      typeof entry.link === 'object' && entry.link !== null
        ? entry.link['@_href']
        : typeof entry.link === 'string'
        ? entry.link
        : null;

    const isShort = Boolean(linkHref && /\/shorts\//i.test(linkHref));
    if (isShort) {
      shortsCount += 1;
    } else {
      longFormCount += 1;
    }

    const publishedRaw = entry?.published;
    const publishedMs = publishedRaw ? Date.parse(publishedRaw) : NaN;
    if (!Number.isFinite(publishedMs) || publishedMs < cutoffMs) continue;

    const videoId = entry['yt:videoId'] || null;

    recentVideos.push({
      id: videoId,
      title: typeof entry.title === 'string' ? entry.title : String(entry.title || 'Untitled Video'),
      url: linkHref || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : null),
      publishedAt: new Date(publishedMs).toISOString(),
      publishedTimeText: formatRelativeTime(publishedMs),
      views: Number.isFinite(parsedViews) ? parsedViews : null,
      isShort
    });
  }

  const avgViews =
    viewSamples.length > 0
      ? Math.round(viewSamples.reduce((acc, n) => acc + n, 0) / viewSamples.length)
      : null;

  let contentFormat = 'Unknown';
  const totalChecked = shortsCount + longFormCount;
  if (totalChecked > 0) {
    const shortsRatio = shortsCount / totalChecked;
    if (shortsRatio <= 0.2 && longFormCount > 0) {
      contentFormat = 'Long-Form';
    } else if (shortsRatio >= 0.7) {
      contentFormat = 'Shorts-Heavy';
    } else {
      contentFormat = 'Mixed';
    }
  }

  recentVideos.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return { recentVideos, videoDescriptions, avgViews, contentFormat };
}

function formatRelativeTime(timestampMs) {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return `${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(diffSec / 86400);
  if (days < 7) {
    return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  const weeks = Math.floor(days / 7);
  if (days < 30) {
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  }
  return '1 month ago';
}

async function enrichChannel(candidate, signal, minVideos2Months = 0) {
  const cached = channelDetailsCache.get(candidate.channelId);
  if (cached && Date.now() - cached.storedAt < CHANNEL_CACHE_TTL_MS) {
    return cached.value;
  }

  // Fetch lightweight RSS first (~15KB) to skip inactive channels before downloading ~850KB /about HTML
  const rss = await fetchChannelRssVideos(candidate.channelId, signal);
  const recentVideos = rss.recentVideos || [];
  if (minVideos2Months > 0 && recentVideos.length < minVideos2Months) {
    return {
      channelId: candidate.channelId,
      name: candidate.name,
      subscriberCount: candidate.subscriberCount,
      videosLast2Months: recentVideos.length,
      skippedBeforeAbout: true
    };
  }

  const about = await fetchChannelAbout(candidate.channelId, signal);

  const description = about.description || candidate.snippetDescription || '';
  const socialLinks = extractSocialLinks(about.aboutLinks, description);
  const emails = extractEmails([description, ...(rss.videoDescriptions || [])]);
  const emailSource = emails.length > 0 ? 'YouTube Bio' : null;

  const enriched = {
    channelId: candidate.channelId,
    name: candidate.name,
    handle: candidate.handle || about.handle || '',
    url: about.canonicalUrl || candidate.url,
    subscriberCount:
      candidate.subscriberCount !== null ? candidate.subscriberCount : about.subscriberCount,
    subscriberCountText: candidate.subscriberCountText || about.subscriberCountText || null,
    country: about.country || null,
    videoCount: about.videoCount,
    videoCountText: about.videoCountText || null,
    viewCount: about.viewCount,
    viewCountText: about.viewCountText || null,
    avgViews: rss.avgViews ?? null,
    contentFormat: rss.contentFormat || 'Unknown',
    description,
    avatarUrl: candidate.avatarUrl,
    isVerified: candidate.isVerified,
    joinedDateText: about.joinedDateText || null,
    joinedDate: about.joinedDate || null,
    emails,
    emailSource,
    websiteChecked: false,
    socialLinks,
    videosLast2Months: recentVideos.length,
    recentVideos: recentVideos.slice(0, 5),
    allRecentVideosCount: recentVideos.length
  };

  channelDetailsCache.set(candidate.channelId, {
    storedAt: Date.now(),
    value: enriched
  });

  return enriched;
}

async function ensureWebsiteEmails(channel, signal) {
  if (channel.emails.length > 0 || channel.websiteChecked) {
    return channel;
  }
  const websiteUrls = (channel.socialLinks || [])
    .filter((s) => s.platform === 'Website')
    .map((s) => s.url);

  channel.websiteChecked = true;
  if (websiteUrls.length > 0) {
    const siteEmails = await fetchWebsiteEmails(websiteUrls, signal);
    if (siteEmails.length > 0) {
      channel.emails = siteEmails;
      channel.emailSource = 'Website';
    }
  }

  channelDetailsCache.set(channel.channelId, {
    storedAt: Date.now(),
    value: channel
  });

  return channel;
}

async function getExpandedQueries(baseQuery, country) {
  const clean = typeof baseQuery === 'string' ? baseQuery.trim() : '';
  if (!clean) return [];

  const region = toRegionParam(country) || 'US';
  const prefixes = [clean, `${clean} c`, `${clean} m`, `${clean} t`, `${clean} w`, `${clean} p`];

  const suggestResults = await Promise.allSettled(
    prefixes.map(async (q) => {
      const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&gl=${encodeURIComponent(
        region
      )}&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(2500)
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data?.[1]) ? data[1] : [];
    })
  );

  const suffixes = [
    `${clean} coach`,
    `${clean} tips`,
    `${clean} channel`,
    `${clean} training`,
    `${clean} podcast`,
    `${clean} tutorial`,
    `${clean} vlog`,
    `${clean} guide`,
    `${clean} 2026`
  ];
  if (region === 'US') {
    suffixes.unshift(`${clean} usa`);
  }

  const seen = new Set();
  const queries = [];
  const addQuery = (q) => {
    if (!q || typeof q !== 'string') return;
    const trimmed = q.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(trimmed);
  };

  addQuery(clean);
  for (const s of suffixes) {
    addQuery(s);
  }
  for (const outcome of suggestResults) {
    if (outcome.status === 'fulfilled') {
      for (const item of outcome.value) {
        if (!/pacer test|push up test|curl up test/i.test(item)) {
          addQuery(item);
        }
      }
    }
  }

  return queries.slice(0, 20);
}

function passesSubscriberPreFilter(subscriberCount, minSubs, maxSubs) {
  if (minSubs === null && maxSubs === null) return true;
  if (subscriberCount === null || !Number.isFinite(subscriberCount)) {
    // Hidden or missing subscriber counts cannot verify min/max subscriber bounds
    return false;
  }
  if (minSubs !== null && subscriberCount < minSubs) return false;
  if (maxSubs !== null && subscriberCount > maxSubs) return false;
  return true;
}

async function streamChannelSearch(options, callbacks, signal) {
  const { onStatus, onChannel, onDone } = callbacks;

  const query = typeof options.query === 'string' ? options.query.trim() : '';
  if (!query) {
    throw new Error('Search query is required.');
  }

  const minSubs =
    options.minSubs !== undefined && options.minSubs !== null && options.minSubs !== ''
      ? Number(options.minSubs)
      : null;
  const maxSubs =
    options.maxSubs !== undefined && options.maxSubs !== null && options.maxSubs !== ''
      ? Number(options.maxSubs)
      : null;
  const country =
    typeof options.country === 'string' && options.country.trim() ? options.country.trim() : 'ALL';
  const rawMinVideos = parseInt(options.minVideos2Months, 10);
  const minVideos2Months = Number.isFinite(rawMinVideos)
    ? Math.min(Math.max(rawMinVideos, 0), 10)
    : 1;
  const hasEmail = Boolean(options.hasEmail);
  const hasSocial = Boolean(options.hasSocial);
  const createdFrom = normalizeDateInput(options.createdFrom);
  const createdTo = normalizeDateInput(options.createdTo);
  const includeUnknownCountry = Boolean(options.includeUnknownCountry);
  const searchMode = ['channels', 'videos', 'both'].includes(options.searchMode)
    ? options.searchMode
    : 'channels';

  if (minSubs !== null && (!Number.isFinite(minSubs) || minSubs < 0)) {
    throw new Error('Minimum subscribers must be a non-negative number.');
  }
  if (maxSubs !== null && (!Number.isFinite(maxSubs) || maxSubs < 0)) {
    throw new Error('Maximum subscribers must be a non-negative number.');
  }
  if (minSubs !== null && maxSubs !== null && minSubs > maxSubs) {
    throw new Error('Minimum subscribers cannot exceed maximum subscribers.');
  }

  const region = toRegionParam(country);
  const seenIds = new Set();
  const startedAt = Date.now();
  const searchPasses = searchMode === 'both' ? ['channels', 'videos'] : [searchMode];

  let page = 0;
  let channelsChecked = 0;
  let preFilteredOut = 0;
  let enrichedCount = 0;
  let matchesFound = 0;
  let stopped = false;

  const emitProgress = () => {
    onStatus({
      page,
      channelsChecked,
      preFilteredOut,
      enrichedCount,
      matchesFound
    });
  };

  try {
    for (const passType of searchPasses) {
      if (signal?.aborted) {
        stopped = true;
        break;
      }

      let apiKey = null;
      let context = null;
      let continuationToken = null;
      let passPage = 0;

      while (!signal?.aborted) {
        passPage += 1;
        page += 1;
        emitProgress();

        let pageResult;
        if (passPage === 1) {
          const initRes = await fetchInitialSearch(query, region, passType, signal);
          apiKey = initRes.apiKey;
          context = initRes.context;
          pageResult = {
            channels: initRes.channels,
            continuationToken: initRes.continuationToken
          };
        } else {
          if (!apiKey || !context || !continuationToken) break;
          await sleep(PAGE_DELAY_MS, signal);
          pageResult = await fetchNextSearchPage(
            apiKey,
            context,
            continuationToken,
            passType === 'videos',
            signal
          );
        }

        if (signal?.aborted) {
          stopped = true;
          break;
        }

        const newCandidates = [];
        for (const ch of pageResult.channels) {
          if (seenIds.has(ch.channelId)) continue;
          seenIds.add(ch.channelId);
          channelsChecked += 1;

          // Video search results do not include subscriber counts, so only pre-filter when known
          // (or when channel search returned hidden subscriber count).
          if (!ch.fromVideoSearch && !passesSubscriberPreFilter(ch.subscriberCount, minSubs, maxSubs)) {
            preFilteredOut += 1;
            continue;
          }
          newCandidates.push(ch);
        }

        emitProgress();

        // Enrich passing candidates in batches of 3 with 250ms delay between batches
        for (let i = 0; i < newCandidates.length; i += ENRICH_CONCURRENCY) {
          if (signal?.aborted) {
            stopped = true;
            break;
          }

          const batch = newCandidates.slice(i, i + ENRICH_CONCURRENCY);
          const settled = await Promise.allSettled(
            batch.map((candidate) => enrichChannel(candidate, signal, minVideos2Months))
          );

          const preMatched = [];
          for (const outcome of settled) {
            if (outcome.status !== 'fulfilled') {
              if (outcome.reason?.name === 'AbortError') {
                stopped = true;
              }
              continue;
            }

            enrichedCount += 1;
            const channel = outcome.value;
            if (channel.skippedBeforeAbout) {
              continue;
            }

            // Filter cheap metadata criteria BEFORE running slow website email fallbacks
            if (!passesSubscriberPreFilter(channel.subscriberCount, minSubs, maxSubs)) {
              continue;
            }
            if (!matchesCountry(channel.country, country, includeUnknownCountry)) {
              continue;
            }
            if (channel.videosLast2Months < minVideos2Months) {
              continue;
            }
            if (hasSocial && (!channel.socialLinks || channel.socialLinks.length === 0)) {
              continue;
            }
            if (!matchesCreatedDateRange(channel.joinedDate, createdFrom, createdTo)) {
              continue;
            }
            preMatched.push(channel);
          }

          // Run website email fallback ONLY on channels that passed all other filters
          if (preMatched.length > 0 && !signal?.aborted) {
            await Promise.allSettled(
              preMatched.map((ch) => ensureWebsiteEmails(ch, signal))
            );
            for (const channel of preMatched) {
              if (signal?.aborted) {
                stopped = true;
                break;
              }
              if (hasEmail && (!channel.emails || channel.emails.length === 0)) {
                continue;
              }
              matchesFound += 1;
              onChannel(channel);
            }
          }

          emitProgress();

          if (signal?.aborted) {
            stopped = true;
            break;
          }

          if (i + ENRICH_CONCURRENCY < newCandidates.length) {
            await sleep(BATCH_DELAY_MS, signal);
          }
        }

        continuationToken = pageResult.continuationToken;
        if (!continuationToken || pageResult.channels.length === 0) {
          break;
        }
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      stopped = true;
    } else {
      throw err;
    }
  }

  onDone({
    page,
    channelsChecked,
    preFilteredOut,
    enrichedCount,
    matchesFound,
    stopped,
    elapsedMs: Date.now() - startedAt
  });
}

module.exports = {
  streamChannelSearch,
  getExpandedQueries,
  cleanExternalUrl,
  detectPlatform,
  extractSocialLinks,
  extractEmails,
  extractMailtoAndTextEmails,
  fetchWebsiteEmails,
  parseJoinedDate,
  matchesCreatedDateRange
};
