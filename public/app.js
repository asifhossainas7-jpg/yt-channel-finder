const form = document.getElementById('filter-form');
const queryInput = document.getElementById('query');
const searchModeSelect = document.getElementById('searchMode');
const deepSearchCheckbox = document.getElementById('deepSearch');
const minSubsInput = document.getElementById('minSubs');
const maxSubsInput = document.getElementById('maxSubs');
const countrySelect = document.getElementById('country');
const includeUnknownCountryCheckbox = document.getElementById('includeUnknownCountry');
const minVideosInput = document.getElementById('minVideos2Months');
const minVideosBadge = document.getElementById('minVideosBadge');
const createdPresetSelect = document.getElementById('createdPreset');
const createdCustomRow = document.getElementById('createdCustomRow');
const createdFromInput = document.getElementById('createdFrom');
const createdToInput = document.getElementById('createdTo');
const hasEmailCheckbox = document.getElementById('hasEmail');
const hasSocialCheckbox = document.getElementById('hasSocial');
const searchBtn = document.getElementById('search-btn');
const stopBtn = document.getElementById('stop-btn');
const resetBtn = document.getElementById('reset-btn');

const activeFiltersBar = document.getElementById('active-filters-bar');
const activeFiltersChips = document.getElementById('active-filters-chips');
const clearAllFiltersBtn = document.getElementById('clear-all-filters-btn');

const resultsCountEl = document.getElementById('results-count');
const resultsMetaEl = document.getElementById('results-meta');
const metaScannedEl = document.getElementById('meta-scanned');
const metaSkippedEl = document.getElementById('meta-skipped');
const metaStatusEl = document.getElementById('meta-status');
const toolbarKeywordInput = document.getElementById('toolbarKeyword');
const toolbarMinAvgViewsInput = document.getElementById('toolbarMinAvgViews');
const toolbarContentTypeSelect = document.getElementById('toolbarContentType');
const toolbarPlatformSelect = document.getElementById('toolbarPlatform');
const toolbarCreatedPresetSelect = document.getElementById('toolbarCreatedPreset');
const sortSelect = document.getElementById('sort-select');
const hideExportedCheckbox = document.getElementById('hideExported');
const resetExportHistoryBtn = document.getElementById('resetExportHistoryBtn');
const pitchTemplateBtn = document.getElementById('pitchTemplateBtn');
const exportCsvBtn = document.getElementById('export-csv-btn');
const liveStatusBar = document.getElementById('live-status-bar');
const liveStatusText = document.getElementById('live-status-text');
const alertBanner = document.getElementById('alert-banner');

const emptyState = document.getElementById('empty-state');
const loadingState = document.getElementById('loading-state');
const loadingSubtitle = document.getElementById('loading-subtitle');
const noResultsState = document.getElementById('no-results-state');
const noResultsDetail = document.getElementById('no-results-detail');
const noResultsActions = document.getElementById('no-results-actions');
const resultsList = document.getElementById('results-list');

const pitchModal = document.getElementById('pitchModal');
const pitchTemplateInput = document.getElementById('pitchTemplateInput');
const closePitchModalBtn = document.getElementById('closePitchModalBtn');
const savePitchTemplateBtn = document.getElementById('savePitchTemplateBtn');
const resetPitchTemplateBtn = document.getElementById('resetPitchTemplateBtn');
const pitchSavedToast = document.getElementById('pitchSavedToast');

const EXPORTED_IDS_KEY = 'exportedChannelIds';
const PITCH_TEMPLATE_KEY = 'outreachPitchTemplate';
const DEFAULT_PITCH_TEMPLATE = `Hi {{channelName}},

I came across your YouTube channel and really enjoyed your recent videos. I'd love to explore a quick collaboration opportunity with you.

Open to a brief chat this week?

Best regards,`;

const COUNTRY_ALIASES_CLIENT = {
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

let currentChannels = [];
let seenChannelIds = new Set();
let expandedChannelIds = new Set();
let activeEventSource = null;
let searchRunToken = 0;
let renderTimer = null;
let lastQuery = '';
let lastStatus = {
  page: 0,
  channelsChecked: 0,
  preFilteredOut: 0,
  enrichedCount: 0,
  matchesFound: 0,
  queryIndex: 0,
  totalQueries: 1,
  activeQuery: ''
};
let lastFilters = null;

function loadExportedIds() {
  try {
    const raw = localStorage.getItem(EXPORTED_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveExportedIds(idSet) {
  try {
    localStorage.setItem(EXPORTED_IDS_KEY, JSON.stringify([...idSet]));
  } catch {
    // ignore storage quota errors
  }
}

function loadPitchTemplate() {
  try {
    const saved = localStorage.getItem(PITCH_TEMPLATE_KEY);
    return saved && saved.trim() ? saved : DEFAULT_PITCH_TEMPLATE;
  } catch {
    return DEFAULT_PITCH_TEMPLATE;
  }
}

function savePitchTemplate(text) {
  try {
    localStorage.setItem(PITCH_TEMPLATE_KEY, text);
  } catch {
    // ignore storage errors
  }
}

let exportedChannelIds = loadExportedIds();

function yearsAgoDateStr(years) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

function getActiveCreatedRange() {
  const preset = createdPresetSelect.value;
  if (preset === '1y') {
    return { from: yearsAgoDateStr(1), to: null, label: 'Last 1 year' };
  }
  if (preset === '2y') {
    return { from: yearsAgoDateStr(2), to: null, label: 'Last 2 years' };
  }
  if (preset === '5y') {
    return { from: yearsAgoDateStr(5), to: null, label: 'Last 5 years' };
  }
  if (preset === 'custom') {
    const from = createdFromInput.value || null;
    const to = createdToInput.value || null;
    if (!from && !to) return { from: null, to: null, label: null };
    if (from && to) {
      return { from, to, label: `${from} – ${to}` };
    }
    if (from) return { from, to: null, label: `From ${from}` };
    return { from: null, to, label: `Until ${to}` };
  }
  return { from: null, to: null, label: null };
}

function updateMinVideosBadge() {
  const val = Number(minVideosInput.value);
  minVideosBadge.textContent = val === 0 ? 'Any' : `${val}+`;
}

function syncCreatedControls(source) {
  const val = source === 'toolbar' ? toolbarCreatedPresetSelect.value : createdPresetSelect.value;
  createdPresetSelect.value = val;
  toolbarCreatedPresetSelect.value = val;
  createdCustomRow.hidden = val !== 'custom';
  if (val === 'custom' && source === 'toolbar' && !createdFromInput.value) {
    createdFromInput.focus();
  }
}

function applyClientFiltersAndChips() {
  renderFilterChips();
  if (currentChannels.length > 0) {
    renderSortedChannels();
  }
}

function clearAllActiveFilters() {
  searchModeSelect.value = 'channels';
  minSubsInput.value = '';
  maxSubsInput.value = '';
  countrySelect.value = 'ALL';
  includeUnknownCountryCheckbox.checked = false;
  minVideosInput.value = '0';
  updateMinVideosBadge();
  createdPresetSelect.value = 'any';
  toolbarCreatedPresetSelect.value = 'any';
  createdFromInput.value = '';
  createdToInput.value = '';
  createdCustomRow.hidden = true;
  hasEmailCheckbox.checked = false;
  hasSocialCheckbox.checked = false;
  toolbarKeywordInput.value = '';
  toolbarMinAvgViewsInput.value = '';
  toolbarContentTypeSelect.value = 'ALL';
  toolbarPlatformSelect.value = 'ALL';
  hideExportedCheckbox.checked = false;
  applyClientFiltersAndChips();
}

function getActiveFilterChips() {
  const chips = [];

  if (searchModeSelect.value && searchModeSelect.value !== 'channels') {
    const modeLabel =
      searchModeSelect.value === 'videos' ? 'Video Topic Search' : 'Both (Combined)';
    chips.push({
      key: 'searchMode',
      label: `Mode: ${modeLabel}`,
      clear: () => {
        searchModeSelect.value = 'channels';
      }
    });
  }

  const minSubs = minSubsInput.value.trim();
  if (minSubs !== '') {
    chips.push({
      key: 'minSubs',
      label: `Min Subs: ${Number(minSubs).toLocaleString()}`,
      clear: () => {
        minSubsInput.value = '';
      }
    });
  }

  const maxSubs = maxSubsInput.value.trim();
  if (maxSubs !== '') {
    chips.push({
      key: 'maxSubs',
      label: `Max Subs: ${Number(maxSubs).toLocaleString()}`,
      clear: () => {
        maxSubsInput.value = '';
      }
    });
  }

  if (countrySelect.value && countrySelect.value !== 'ALL') {
    chips.push({
      key: 'country',
      label: `Country: ${countrySelect.value}${includeUnknownCountryCheckbox.checked ? ' (+Unlisted)' : ''}`,
      clear: () => {
        countrySelect.value = 'ALL';
        includeUnknownCountryCheckbox.checked = false;
      }
    });
  }

  const minVideos = Number(minVideosInput.value);
  if (minVideos > 0) {
    chips.push({
      key: 'minVideos2Months',
      label: `Min Videos (60d): ${minVideos}+`,
      clear: () => {
        minVideosInput.value = '0';
        updateMinVideosBadge();
      }
    });
  }

  const createdRange = getActiveCreatedRange();
  if (createdRange.label) {
    chips.push({
      key: 'created',
      label: `Created: ${createdRange.label}`,
      clear: () => {
        createdPresetSelect.value = 'any';
        toolbarCreatedPresetSelect.value = 'any';
        createdFromInput.value = '';
        createdToInput.value = '';
        createdCustomRow.hidden = true;
      }
    });
  }

  if (hasEmailCheckbox.checked) {
    chips.push({
      key: 'hasEmail',
      label: 'Has Email',
      clear: () => {
        hasEmailCheckbox.checked = false;
      }
    });
  }

  if (hasSocialCheckbox.checked) {
    chips.push({
      key: 'hasSocial',
      label: 'Has Social',
      clear: () => {
        hasSocialCheckbox.checked = false;
      }
    });
  }

  const kw = toolbarKeywordInput.value.trim();
  if (kw) {
    chips.push({
      key: 'keyword',
      label: `Keyword: ${kw}`,
      clear: () => {
        toolbarKeywordInput.value = '';
      }
    });
  }

  const minAvgViews = toolbarMinAvgViewsInput.value.trim();
  if (minAvgViews !== '') {
    chips.push({
      key: 'minAvgViews',
      label: `Min Avg Views: ${Number(minAvgViews).toLocaleString()}`,
      clear: () => {
        toolbarMinAvgViewsInput.value = '';
      }
    });
  }

  if (toolbarContentTypeSelect.value && toolbarContentTypeSelect.value !== 'ALL') {
    const ctLabel =
      toolbarContentTypeSelect.value === 'long_form' ? 'Long-Form Only' : 'No Shorts-Only';
    chips.push({
      key: 'contentType',
      label: `Content: ${ctLabel}`,
      clear: () => {
        toolbarContentTypeSelect.value = 'ALL';
      }
    });
  }

  if (toolbarPlatformSelect.value && toolbarPlatformSelect.value !== 'ALL') {
    chips.push({
      key: 'platform',
      label: `Platform: ${toolbarPlatformSelect.value}`,
      clear: () => {
        toolbarPlatformSelect.value = 'ALL';
      }
    });
  }

  if (hideExportedCheckbox.checked) {
    chips.push({
      key: 'hideExported',
      label: 'Hide Exported',
      clear: () => {
        hideExportedCheckbox.checked = false;
      }
    });
  }

  return chips;
}

function renderFilterChips() {
  const chips = getActiveFilterChips();
  activeFiltersChips.innerHTML = '';

  if (chips.length === 0) {
    activeFiltersBar.hidden = true;
    return;
  }

  for (const chip of chips) {
    const el = document.createElement('span');
    el.className = 'filter-chip';

    const text = document.createElement('span');
    text.textContent = chip.label;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'filter-chip-remove';
    removeBtn.setAttribute('aria-label', `Remove ${chip.label} filter`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      chip.clear();
      applyClientFiltersAndChips();
    });

    el.appendChild(text);
    el.appendChild(removeBtn);
    activeFiltersChips.appendChild(el);
  }

  activeFiltersBar.hidden = false;
}

// Sidebar & Toolbar Event Listeners
searchModeSelect.addEventListener('change', applyClientFiltersAndChips);

minVideosInput.addEventListener('input', () => {
  updateMinVideosBadge();
  applyClientFiltersAndChips();
});

minSubsInput.addEventListener('change', applyClientFiltersAndChips);
maxSubsInput.addEventListener('change', applyClientFiltersAndChips);
countrySelect.addEventListener('change', applyClientFiltersAndChips);
includeUnknownCountryCheckbox.addEventListener('change', applyClientFiltersAndChips);

createdPresetSelect.addEventListener('change', () => {
  syncCreatedControls('sidebar');
  applyClientFiltersAndChips();
});

toolbarCreatedPresetSelect.addEventListener('change', () => {
  syncCreatedControls('toolbar');
  applyClientFiltersAndChips();
});

createdFromInput.addEventListener('change', applyClientFiltersAndChips);
createdToInput.addEventListener('change', applyClientFiltersAndChips);
hasEmailCheckbox.addEventListener('change', applyClientFiltersAndChips);
hasSocialCheckbox.addEventListener('change', applyClientFiltersAndChips);
toolbarKeywordInput.addEventListener('input', applyClientFiltersAndChips);
toolbarMinAvgViewsInput.addEventListener('input', applyClientFiltersAndChips);
toolbarContentTypeSelect.addEventListener('change', applyClientFiltersAndChips);
toolbarPlatformSelect.addEventListener('change', applyClientFiltersAndChips);
hideExportedCheckbox.addEventListener('change', applyClientFiltersAndChips);

clearAllFiltersBtn.addEventListener('click', () => {
  clearAllActiveFilters();
});

resetExportHistoryBtn.addEventListener('click', () => {
  exportedChannelIds.clear();
  saveExportedIds(exportedChannelIds);
  if (currentChannels.length > 0) {
    renderSortedChannels();
  }
});

// Pitch Template Modal
pitchTemplateBtn.addEventListener('click', () => {
  pitchTemplateInput.value = loadPitchTemplate();
  pitchSavedToast.hidden = true;
  pitchModal.hidden = false;
  pitchTemplateInput.focus();
});

closePitchModalBtn.addEventListener('click', () => {
  pitchModal.hidden = true;
});

pitchModal.addEventListener('click', (e) => {
  if (e.target === pitchModal) {
    pitchModal.hidden = true;
  }
});

savePitchTemplateBtn.addEventListener('click', () => {
  savePitchTemplate(pitchTemplateInput.value);
  pitchSavedToast.hidden = false;
  setTimeout(() => {
    pitchSavedToast.hidden = true;
  }, 1500);
});

resetPitchTemplateBtn.addEventListener('click', () => {
  pitchTemplateInput.value = DEFAULT_PITCH_TEMPLATE;
  savePitchTemplate(DEFAULT_PITCH_TEMPLATE);
  pitchSavedToast.hidden = false;
  setTimeout(() => {
    pitchSavedToast.hidden = true;
  }, 1500);
});

resetBtn.addEventListener('click', () => {
  if (activeEventSource) {
    stopActiveSearch();
  }
  form.reset();
  searchModeSelect.value = 'channels';
  deepSearchCheckbox.checked = true;
  includeUnknownCountryCheckbox.checked = false;
  minVideosInput.value = '1';
  updateMinVideosBadge();
  createdPresetSelect.value = 'any';
  toolbarCreatedPresetSelect.value = 'any';
  createdCustomRow.hidden = true;
  toolbarKeywordInput.value = '';
  toolbarMinAvgViewsInput.value = '';
  toolbarContentTypeSelect.value = 'ALL';
  toolbarPlatformSelect.value = 'ALL';
  hideExportedCheckbox.checked = false;
  hideAlert();
  applyClientFiltersAndChips();
});

stopBtn.addEventListener('click', () => {
  stopActiveSearch();
});

sortSelect.addEventListener('change', () => {
  renderSortedChannels();
});

exportCsvBtn.addEventListener('click', () => {
  const visible = getSortedChannels();
  if (!visible.length) return;
  exportChannelsToCsv(visible, lastQuery);
  for (const ch of visible) {
    if (ch.channelId) exportedChannelIds.add(ch.channelId);
  }
  saveExportedIds(exportedChannelIds);
  renderSortedChannels();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  hideAlert();

  const query = queryInput.value.trim();
  if (!query) {
    showAlert('Please enter a search query to find YouTube channels.');
    queryInput.focus();
    return;
  }

  const minSubs = minSubsInput.value.trim();
  const maxSubs = maxSubsInput.value.trim();
  if (minSubs && maxSubs && Number(minSubs) > Number(maxSubs)) {
    showAlert('Min Subscribers cannot be greater than Max Subscribers.');
    return;
  }

  const createdRange = getActiveCreatedRange();
  if (createdRange.from && createdRange.to && createdRange.from > createdRange.to) {
    showAlert('Channel Created "From" date cannot be after "To" date.');
    return;
  }

  if (activeEventSource) {
    stopActiveSearch(true);
  }

  lastQuery = query;
  lastFilters = {
    query,
    searchMode: searchModeSelect.value || 'channels',
    deepSearch: deepSearchCheckbox.checked,
    minSubs: minSubs === '' ? null : Number(minSubs),
    maxSubs: maxSubs === '' ? null : Number(maxSubs),
    country: countrySelect.value,
    includeUnknownCountry: includeUnknownCountryCheckbox.checked,
    minVideos2Months: Number(minVideosInput.value),
    hasEmail: hasEmailCheckbox.checked,
    hasSocial: hasSocialCheckbox.checked,
    createdFrom: createdRange.from,
    createdTo: createdRange.to
  };

  currentChannels = [];
  seenChannelIds.clear();
  expandedChannelIds.clear();
  resultsList.innerHTML = '';
  lastStatus = {
    page: 0,
    channelsChecked: 0,
    preFilteredOut: 0,
    enrichedCount: 0,
    matchesFound: 0,
    queryIndex: 0,
    totalQueries: 1,
    activeQuery: query
  };

  renderFilterChips();
  startStreamingSearch(lastFilters);
});

function scheduleRender() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    if (currentChannels.length > 0) {
      renderSortedChannels();
    }
  }, 120);
}

async function fetchSubQueries(filters) {
  if (!filters.deepSearch) return [filters.query];
  try {
    const params = new URLSearchParams({
      query: filters.query,
      country: filters.country || 'ALL'
    });
    const res = await fetch(`/api/suggestions?${params.toString()}`);
    if (!res.ok) return [filters.query];
    const data = await res.json();
    if (Array.isArray(data.queries) && data.queries.length > 0) {
      return data.queries;
    }
  } catch {
    // Fallback to primary query if suggestions fail
  }
  return [filters.query];
}

function runSingleQueryStream(subQuery, queryIndex, totalQueries, filters, cumulative, runToken) {
  return new Promise((resolve) => {
    if (runToken !== searchRunToken) {
      return resolve({ aborted: true, error: null });
    }

    const params = new URLSearchParams();
    params.set('query', subQuery);
    params.set('searchMode', filters.searchMode || 'channels');
    if (filters.minSubs !== null) params.set('minSubs', String(filters.minSubs));
    if (filters.maxSubs !== null) params.set('maxSubs', String(filters.maxSubs));
    params.set('country', filters.country || 'ALL');
    if (filters.includeUnknownCountry) params.set('includeUnknownCountry', 'true');
    params.set('minVideos2Months', String(filters.minVideos2Months ?? 1));
    if (filters.hasEmail) params.set('hasEmail', 'true');
    if (filters.hasSocial) params.set('hasSocial', 'true');
    if (filters.createdFrom) params.set('createdFrom', filters.createdFrom);
    if (filters.createdTo) params.set('createdTo', filters.createdTo);

    const es = new EventSource(`/api/scrape/stream?${params.toString()}`);
    activeEventSource = es;

    let currentSummary = { page: 0, channelsChecked: 0, preFilteredOut: 0, enrichedCount: 0 };
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (activeEventSource === es) {
        es.close();
        activeEventSource = null;
      }
      cumulative.page += currentSummary.page || 0;
      cumulative.channelsChecked += currentSummary.channelsChecked || 0;
      cumulative.preFilteredOut += currentSummary.preFilteredOut || 0;
      cumulative.enrichedCount += currentSummary.enrichedCount || 0;
      resolve(result);
    };

    es.addEventListener('status', (e) => {
      if (runToken !== searchRunToken) return finish({ aborted: true, error: null });
      currentSummary = JSON.parse(e.data);
      lastStatus = {
        page: cumulative.page + (currentSummary.page || 0),
        channelsChecked: cumulative.channelsChecked + (currentSummary.channelsChecked || 0),
        preFilteredOut: cumulative.preFilteredOut + (currentSummary.preFilteredOut || 0),
        enrichedCount: cumulative.enrichedCount + (currentSummary.enrichedCount || 0),
        matchesFound: currentChannels.length,
        queryIndex,
        totalQueries,
        activeQuery: subQuery
      };
      updateLiveStatus(lastStatus);
    });

    es.addEventListener('channel', (e) => {
      if (runToken !== searchRunToken) return finish({ aborted: true, error: null });
      const channel = JSON.parse(e.data);
      if (channel.channelId && seenChannelIds.has(channel.channelId)) {
        return;
      }
      if (channel.channelId) {
        seenChannelIds.add(channel.channelId);
      }
      currentChannels.push(channel);
      lastStatus.matchesFound = currentChannels.length;
      updateLiveStatus(lastStatus);
      scheduleRender();
    });

    es.addEventListener('done', (e) => {
      currentSummary = JSON.parse(e.data);
      lastStatus = {
        page: cumulative.page + (currentSummary.page || 0),
        channelsChecked: cumulative.channelsChecked + (currentSummary.channelsChecked || 0),
        preFilteredOut: cumulative.preFilteredOut + (currentSummary.preFilteredOut || 0),
        enrichedCount: cumulative.enrichedCount + (currentSummary.enrichedCount || 0),
        matchesFound: currentChannels.length,
        queryIndex,
        totalQueries,
        activeQuery: subQuery
      };
      finish({ aborted: Boolean(currentSummary.stopped), error: null });
    });

    es.addEventListener('scrape_error', (e) => {
      const payload = JSON.parse(e.data);
      finish({ aborted: false, error: payload.message || 'YouTube scrape error' });
    });

    es.onerror = () => {
      if (runToken !== searchRunToken) {
        return finish({ aborted: true, error: null });
      }
      finish({ aborted: false, error: 'Stream interrupted by proxy or network' });
    };
  });
}

async function startStreamingSearch(filters) {
  const runToken = ++searchRunToken;
  setScanningUI(true);

  const queries = await fetchSubQueries(filters);
  if (runToken !== searchRunToken) return;

  const cumulative = { page: 0, channelsChecked: 0, preFilteredOut: 0, enrichedCount: 0 };
  let hadError = null;
  let completedQueries = 0;

  for (let i = 0; i < queries.length; i++) {
    if (runToken !== searchRunToken) break;
    const subQuery = queries[i];
    lastStatus = {
      ...lastStatus,
      queryIndex: i + 1,
      totalQueries: queries.length,
      activeQuery: subQuery
    };
    updateLiveStatus(lastStatus);

    const outcome = await runSingleQueryStream(
      subQuery,
      i + 1,
      queries.length,
      filters,
      cumulative,
      runToken
    );

    if (runToken !== searchRunToken || outcome.aborted) {
      break;
    }

    if (outcome.error) {
      hadError = outcome.error;
      // Continue remaining sub-queries instead of dropping the whole deep search
      continue;
    }
    completedQueries += 1;
  }

  if (runToken !== searchRunToken) return;

  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }

  if (hadError && completedQueries === 0 && currentChannels.length === 0) {
    finalizeSearch('Error');
    showAlert(hadError);
    return;
  }

  if (hadError && currentChannels.length > 0 && completedQueries < queries.length) {
    showAlert(
      `Completed ${completedQueries}/${queries.length} sub-queries (${hadError}); showing all ${currentChannels.length} matches collected.`,
      'warning'
    );
  }

  finalizeSearch('Complete');
}

function stopActiveSearch(silent = false) {
  searchRunToken += 1;
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  cleanupEventSource();
  if (!silent) {
    finalizeSearch('Stopped');
  }
}

function cleanupEventSource() {
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
}

function setScanningUI(isScanning) {
  searchBtn.disabled = isScanning;
  searchBtn.classList.toggle('loading', isScanning);
  searchBtn.querySelector('.btn-label').textContent = isScanning ? 'Scanning…' : 'Search Channels';
  stopBtn.hidden = !isScanning;

  if (isScanning) {
    exportCsvBtn.disabled = true;
    resultsCountEl.textContent = 'Scanning YouTube…';
    resultsMetaEl.hidden = true;
    liveStatusText.textContent = 'Scanning page 1 • 0 channels checked • 0 matches found';
    liveStatusBar.hidden = false;
    showView('loading');
  } else {
    liveStatusBar.hidden = true;
  }
}

function updateLiveStatus(s) {
  const queryPrefix =
    (s.totalQueries || 1) > 1
      ? `Query ${s.queryIndex || 1}/${s.totalQueries} ("${s.activeQuery || ''}") • `
      : '';
  const text = `${queryPrefix}Page ${s.page || 1} • ${s.channelsChecked || 0} channels checked • ${
    s.matchesFound ?? currentChannels.length
  } matches found`;
  liveStatusText.textContent = text;
  if (currentChannels.length === 0) {
    loadingSubtitle.textContent = text;
  }
}

function finalizeSearch(statusLabel) {
  setScanningUI(false);

  const visible = getSortedChannels();
  const count = visible.length;
  resultsCountEl.textContent = `${count} ${count === 1 ? 'channel' : 'channels'} found`;
  metaScannedEl.textContent = `Checked ${lastStatus.channelsChecked || 0} across ${
    lastStatus.page || 0
  } ${lastStatus.page === 1 ? 'page' : 'pages'}`;

  if ((lastStatus.preFilteredOut || 0) > 0) {
    metaSkippedEl.textContent = `${lastStatus.preFilteredOut} pre-filtered`;
    metaSkippedEl.hidden = false;
  } else {
    metaSkippedEl.hidden = true;
  }

  metaStatusEl.textContent = statusLabel;
  metaStatusEl.hidden = false;
  resultsMetaEl.hidden = false;
  exportCsvBtn.disabled = count === 0;

  if (count === 0 && statusLabel !== 'Error') {
    showNoResults();
  } else if (count > 0) {
    renderSortedChannels();
  } else {
    showView('empty');
  }
}

function showView(view) {
  emptyState.hidden = view !== 'empty';
  loadingState.hidden = view !== 'loading';
  noResultsState.hidden = view !== 'no-results';
  resultsList.hidden = view !== 'results';
}

function showAlert(message, type = 'error') {
  alertBanner.textContent = message;
  alertBanner.classList.toggle('warning', type === 'warning');
  alertBanner.hidden = false;
}

function hideAlert() {
  alertBanner.hidden = true;
  alertBanner.textContent = '';
}

function showNoResults() {
  if (currentChannels.length > 0) {
    noResultsDetail.textContent = `Collected ${currentChannels.length} channel(s), but none match all currently selected filters. Remove a filter chip above or click Clear All to view results.`;
    noResultsActions.innerHTML = '';
    noResultsActions.hidden = true;
    showView('no-results');
    return;
  }

  const checked = lastStatus.channelsChecked || 0;
  const skipped = lastStatus.preFilteredOut || 0;
  const enriched = lastStatus.enrichedCount || 0;
  const parts = [];

  if (checked === 0) {
    parts.push('YouTube returned no results for that query. Try broader keywords or switch Search Mode.');
  } else {
    parts.push(`Checked ${checked} channels across ${lastStatus.page || 1} page(s).`);
    if (skipped > 0) {
      parts.push(`${skipped} were outside your subscriber range.`);
    }
    if (enriched > 0) {
      parts.push(
        `${enriched} passed subscriber pre-filtering, but didn't match the remaining filters (country, creation date, recent uploads, or contact criteria).`
      );
    }
  }

  noResultsDetail.textContent = parts.join(' ');
  renderQuickFixActions();
  showView('no-results');
}

function renderQuickFixActions() {
  noResultsActions.innerHTML = '';
  const actions = [];
  const f = lastFilters || {};

  if (f.searchMode === 'channels') {
    actions.push({
      label: 'Try Video Topic Search',
      apply: () => {
        searchModeSelect.value = 'videos';
      }
    });
  }

  if (f.country && f.country !== 'ALL') {
    actions.push({
      label: 'Try All Countries',
      apply: () => {
        countrySelect.value = 'ALL';
      }
    });
  }

  if (f.createdFrom || f.createdTo) {
    actions.push({
      label: 'Clear Creation Date Filter',
      apply: () => {
        createdPresetSelect.value = 'any';
        toolbarCreatedPresetSelect.value = 'any';
        createdFromInput.value = '';
        createdToInput.value = '';
        createdCustomRow.hidden = true;
      }
    });
  }

  if (f.maxSubs !== null && f.maxSubs !== undefined) {
    actions.push({
      label: 'Remove Max Subscribers Limit',
      apply: () => {
        maxSubsInput.value = '';
      }
    });
  }

  if (actions.length === 0) {
    noResultsActions.hidden = true;
    return;
  }

  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-fix-btn';
    btn.textContent = act.label;
    btn.addEventListener('click', () => {
      act.apply();
      renderFilterChips();
      form.requestSubmit();
    });
    noResultsActions.appendChild(btn);
  }
  noResultsActions.hidden = false;
}

function matchesCountryClient(channelCountry, selectedCountry, includeUnknown = false) {
  if (!selectedCountry || selectedCountry === 'ALL') return true;
  if (!channelCountry || typeof channelCountry !== 'string') return Boolean(includeUnknown);
  const actual = channelCountry.trim().toLowerCase();
  const target = selectedCountry.trim().toUpperCase();
  const aliases = COUNTRY_ALIASES_CLIENT[target];
  return aliases ? aliases.includes(actual) : actual === target.toLowerCase();
}

function getFilteredChannels() {
  const minSubs = minSubsInput.value.trim() === '' ? null : Number(minSubsInput.value);
  const maxSubs = maxSubsInput.value.trim() === '' ? null : Number(maxSubsInput.value);
  const country = countrySelect.value;
  const includeUnknownCountry = includeUnknownCountryCheckbox.checked;
  const minVideos = Number(minVideosInput.value);
  const createdRange = getActiveCreatedRange();
  const needEmail = hasEmailCheckbox.checked;
  const needSocial = hasSocialCheckbox.checked;
  const kw = toolbarKeywordInput.value.trim().toLowerCase();
  const minAvgViews =
    toolbarMinAvgViewsInput.value.trim() === '' ? null : Number(toolbarMinAvgViewsInput.value);
  const contentType = toolbarContentTypeSelect.value;
  const platform = toolbarPlatformSelect.value;
  const hideExported = hideExportedCheckbox.checked;

  return currentChannels.filter((ch) => {
    if (minSubs !== null && (ch.subscriberCount === null || ch.subscriberCount < minSubs)) {
      return false;
    }
    if (maxSubs !== null && (ch.subscriberCount === null || ch.subscriberCount > maxSubs)) {
      return false;
    }
    if (!matchesCountryClient(ch.country, country, includeUnknownCountry)) {
      return false;
    }
    if (minVideos > 0 && (ch.videosLast2Months || 0) < minVideos) {
      return false;
    }
    if (createdRange.from || createdRange.to) {
      if (!ch.joinedDate) return false;
      if (createdRange.from && ch.joinedDate < createdRange.from) return false;
      if (createdRange.to && ch.joinedDate > createdRange.to) return false;
    }
    if (needEmail && (!Array.isArray(ch.emails) || ch.emails.length === 0)) {
      return false;
    }
    if (needSocial && (!Array.isArray(ch.socialLinks) || ch.socialLinks.length === 0)) {
      return false;
    }
    if (minAvgViews !== null && Number.isFinite(minAvgViews)) {
      if (ch.avgViews === null || ch.avgViews === undefined || ch.avgViews < minAvgViews) {
        return false;
      }
    }
    if (contentType === 'long_form' && ch.contentFormat !== 'Long-Form') {
      return false;
    }
    if (contentType === 'no_shorts' && ch.contentFormat === 'Shorts-Heavy') {
      return false;
    }
    if (platform && platform !== 'ALL') {
      const hasPlat =
        Array.isArray(ch.socialLinks) && ch.socialLinks.some((s) => s.platform === platform);
      if (!hasPlat) return false;
    }
    if (hideExported && ch.channelId && exportedChannelIds.has(ch.channelId)) {
      return false;
    }
    if (kw) {
      const haystack = [
        ch.name,
        ch.handle,
        ch.description,
        ch.country,
        ...(ch.emails || []),
        ...(ch.recentVideos || []).map((v) => v.title)
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(kw)) return false;
    }
    return true;
  });
}

function getSortedChannels() {
  const mode = sortSelect.value;
  return getFilteredChannels().sort((a, b) => {
    if (mode === 'avgViews') {
      const diff = (b.avgViews || 0) - (a.avgViews || 0);
      if (diff !== 0) return diff;
      return (b.subscriberCount || 0) - (a.subscriberCount || 0);
    }
    if (mode === 'recentUploads') {
      const diff = (b.videosLast2Months || 0) - (a.videosLast2Months || 0);
      if (diff !== 0) return diff;
      return (b.subscriberCount || 0) - (a.subscriberCount || 0);
    }
    const diff = (b.subscriberCount || 0) - (a.subscriberCount || 0);
    if (diff !== 0) return diff;
    return (b.videosLast2Months || 0) - (a.videosLast2Months || 0);
  });
}

function renderSortedChannels() {
  if (!currentChannels.length) return;
  const sorted = getSortedChannels();
  resultsList.innerHTML = '';

  const visibleCount = sorted.length;
  resultsCountEl.textContent = `${visibleCount} ${visibleCount === 1 ? 'channel' : 'channels'} found`;
  exportCsvBtn.disabled = visibleCount === 0;

  if (visibleCount === 0) {
    if (!activeEventSource) {
      showNoResults();
    }
    return;
  }

  for (const channel of sorted) {
    resultsList.appendChild(createChannelCard(channel));
  }

  showView('results');
}

async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

function buildPersonalizedPitch(channelName) {
  const template = loadPitchTemplate();
  return template.replace(/\{\{\s*channelName\s*\}\}/g, channelName || 'there');
}

function createChannelCard(ch) {
  const isExpanded = expandedChannelIds.has(ch.channelId);
  const card = document.createElement('article');
  card.className = isExpanded ? 'channel-card expanded' : 'channel-card';

  const main = document.createElement('div');
  main.className = 'channel-main';

  const identity = document.createElement('div');
  identity.className = 'channel-identity';

  if (ch.avatarUrl) {
    const img = document.createElement('img');
    img.className = 'avatar';
    img.src = ch.avatarUrl;
    img.alt = ch.name;
    img.loading = 'lazy';
    img.onerror = () => {
      img.replaceWith(createAvatarFallback(ch.name));
    };
    identity.appendChild(img);
  } else {
    identity.appendChild(createAvatarFallback(ch.name));
  }

  const titleWrap = document.createElement('div');
  titleWrap.className = 'channel-title-wrap';

  const nameRow = document.createElement('div');
  nameRow.className = 'channel-name-row';

  const link = document.createElement('a');
  link.className = 'channel-link';
  link.href = ch.url || '#';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = ch.name || 'Unknown Channel';
  link.insertAdjacentHTML(
    'beforeend',
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>'
  );
  nameRow.appendChild(link);

  if (ch.isVerified) {
    const verified = document.createElement('span');
    verified.className = 'verified-dot';
    verified.title = 'Verified Channel';
    verified.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm-1.9 14.7L6 12.6l1.5-1.5 2.6 2.6 6.4-6.4 1.5 1.5-7.9 7.9z"/></svg>';
    nameRow.appendChild(verified);
  }

  const countryBadge = document.createElement('span');
  countryBadge.className = 'country-badge';
  countryBadge.textContent = ch.country || 'Unspecified';
  nameRow.appendChild(countryBadge);

  if (ch.contentFormat && ch.contentFormat !== 'Unknown') {
    const formatBadge = document.createElement('span');
    const cls = ch.contentFormat.toLowerCase().replace(/[^a-z]+/g, '-');
    formatBadge.className = `format-badge ${cls}`;
    formatBadge.textContent = ch.contentFormat;
    nameRow.appendChild(formatBadge);
  }

  if (ch.channelId && exportedChannelIds.has(ch.channelId)) {
    const exportedBadge = document.createElement('span');
    exportedBadge.className = 'exported-badge';
    exportedBadge.textContent = 'Exported';
    nameRow.appendChild(exportedBadge);
  }

  const handleEl = document.createElement('div');
  handleEl.className = 'channel-handle';
  const handleParts = [ch.handle || ch.channelId || ''];
  if (ch.joinedDateText) handleParts.push(ch.joinedDateText);
  handleEl.textContent = handleParts.filter(Boolean).join(' · ');

  titleWrap.appendChild(nameRow);
  titleWrap.appendChild(handleEl);
  identity.appendChild(titleWrap);

  const metrics = document.createElement('div');
  metrics.className = 'channel-metrics';

  const subsMetric = document.createElement('div');
  subsMetric.className = 'metric';
  subsMetric.innerHTML = `
    <div class="metric-value">${escapeHtml(formatNumber(ch.subscriberCount, ch.subscriberCountText))}</div>
    <div class="metric-label">Subscribers</div>
  `;

  const avgViewsMetric = document.createElement('div');
  avgViewsMetric.className = 'metric';
  avgViewsMetric.innerHTML = `
    <div class="metric-value">${escapeHtml(formatNumber(ch.avgViews, 'N/A'))}</div>
    <div class="metric-label">Avg Views</div>
  `;

  const videosMetric = document.createElement('div');
  videosMetric.className = 'metric';
  const countDisplay =
    (ch.allRecentVideosCount || 0) >= 15 ? '15+' : String(ch.videosLast2Months ?? 0);
  videosMetric.innerHTML = `
    <div class="metric-value recent-highlight">${countDisplay}</div>
    <div class="metric-label">Videos (60d)</div>
  `;

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'toggle-btn';
  toggleBtn.setAttribute('aria-expanded', String(isExpanded));
  toggleBtn.innerHTML =
    '<span>More Info</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>';

  metrics.appendChild(subsMetric);
  metrics.appendChild(avgViewsMetric);
  metrics.appendChild(videosMetric);
  metrics.appendChild(toggleBtn);

  main.appendChild(identity);
  main.appendChild(metrics);
  card.appendChild(main);

  // Contact Email(s) & Social Media Links Row
  const contactRow = document.createElement('div');
  contactRow.className = 'channel-contact-row';

  const emailsWrap = document.createElement('div');
  emailsWrap.className = 'contact-emails';

  if (Array.isArray(ch.emails) && ch.emails.length > 0) {
    for (const email of ch.emails) {
      const chip = document.createElement('span');
      chip.className = 'email-chip';

      const emailText = document.createElement('span');
      emailText.textContent = email;

      chip.appendChild(emailText);

      if (ch.emailSource) {
        const sourceTag = document.createElement('span');
        sourceTag.className = 'email-source-tag';
        sourceTag.textContent = ch.emailSource;
        chip.appendChild(sourceTag);
      }

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-email-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        await copyTextToClipboard(email);
        copyBtn.textContent = 'Copied';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
          copyBtn.classList.remove('copied');
        }, 1500);
      });

      const copyPitchBtn = document.createElement('button');
      copyPitchBtn.type = 'button';
      copyPitchBtn.className = 'copy-pitch-btn';
      copyPitchBtn.textContent = 'Copy Pitch';
      copyPitchBtn.addEventListener('click', async () => {
        const pitch = buildPersonalizedPitch(ch.name);
        await copyTextToClipboard(pitch);
        copyPitchBtn.textContent = 'Pitch Copied';
        copyPitchBtn.classList.add('copied');
        setTimeout(() => {
          copyPitchBtn.textContent = 'Copy Pitch';
          copyPitchBtn.classList.remove('copied');
        }, 1500);
      });

      chip.appendChild(copyBtn);
      chip.appendChild(copyPitchBtn);
      emailsWrap.appendChild(chip);
    }
  } else {
    const noEmail = document.createElement('span');
    noEmail.className = 'no-email-label';
    noEmail.textContent = 'No email listed';
    emailsWrap.appendChild(noEmail);
  }
  contactRow.appendChild(emailsWrap);

  if (Array.isArray(ch.socialLinks) && ch.socialLinks.length > 0) {
    const socialWrap = document.createElement('div');
    socialWrap.className = 'social-links-wrap';

    for (const social of ch.socialLinks) {
      const pill = document.createElement('a');
      pill.className = 'social-pill';
      pill.href = social.url;
      pill.target = '_blank';
      pill.rel = 'noopener noreferrer';
      pill.title = social.url;
      pill.textContent = social.platform || 'Website';
      pill.insertAdjacentHTML(
        'beforeend',
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>'
      );
      socialWrap.appendChild(pill);
    }

    contactRow.appendChild(socialWrap);
  }

  card.appendChild(contactRow);

  const details = document.createElement('div');
  details.className = 'channel-details';
  details.hidden = !isExpanded;

  const statsRow = document.createElement('div');
  statsRow.className = 'details-stats';
  statsRow.innerHTML = `
    <div class="details-stat">
      <span>Total Views</span>
      <span>${escapeHtml(formatNumber(ch.viewCount, ch.viewCountText))}</span>
    </div>
    <div class="details-stat">
      <span>Total Videos</span>
      <span>${escapeHtml(formatNumber(ch.videoCount, ch.videoCountText))}</span>
    </div>
    <div class="details-stat">
      <span>Avg Views / Video</span>
      <span>${escapeHtml(formatNumber(ch.avgViews, 'N/A'))}</span>
    </div>
    ${
      ch.joinedDateText
        ? `<div class="details-stat"><span>Joined</span><span>${escapeHtml(ch.joinedDateText)}</span></div>`
        : ''
    }
  `;
  details.appendChild(statsRow);

  if (ch.description) {
    const desc = document.createElement('p');
    desc.className = 'details-description';
    desc.textContent = ch.description;
    details.appendChild(desc);
  }

  const videosBlock = document.createElement('div');
  videosBlock.className = 'recent-videos-block';
  const heading = document.createElement('h4');
  heading.textContent = `Recent Videos in Last 60 Days (${
    (ch.allRecentVideosCount || 0) >= 15 ? '15+ via RSS' : ch.videosLast2Months || 0
  })`;
  videosBlock.appendChild(heading);

  if (Array.isArray(ch.recentVideos) && ch.recentVideos.length > 0) {
    const ul = document.createElement('ul');
    ul.className = 'recent-videos-list';

    for (const vid of ch.recentVideos) {
      const li = document.createElement('li');
      li.className = 'recent-video-item';

      const vidLink = document.createElement('a');
      vidLink.href = vid.url || '#';
      vidLink.target = '_blank';
      vidLink.rel = 'noopener noreferrer';
      vidLink.textContent = vid.title || 'Untitled Video';
      vidLink.title = vid.title || '';

      const vidMeta = document.createElement('div');
      vidMeta.className = 'recent-video-meta';
      const dateStr = formatShortDate(vid.publishedAt);
      const parts = [vid.publishedTimeText ? `${vid.publishedTimeText} (${dateStr})` : dateStr];
      if (typeof vid.views === 'number') parts.push(`${formatNumber(vid.views)} views`);
      if (vid.isShort) parts.push('Short');
      vidMeta.textContent = parts.join(' · ');

      li.appendChild(vidLink);
      li.appendChild(vidMeta);
      ul.appendChild(li);
    }

    videosBlock.appendChild(ul);
  }

  details.appendChild(videosBlock);
  card.appendChild(details);

  toggleBtn.addEventListener('click', () => {
    const nextExpanded = details.hidden;
    details.hidden = !nextExpanded;
    card.classList.toggle('expanded', nextExpanded);
    toggleBtn.setAttribute('aria-expanded', String(nextExpanded));
    if (nextExpanded) {
      expandedChannelIds.add(ch.channelId);
    } else {
      expandedChannelIds.delete(ch.channelId);
    }
  });

  return card;
}

function createAvatarFallback(name) {
  const div = document.createElement('div');
  div.className = 'avatar-fallback';
  const initials = (name || 'YT')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  div.textContent = initials || 'YT';
  return div;
}

function formatNumber(num, fallbackText) {
  if (typeof num === 'number' && Number.isFinite(num)) {
    if (num >= 1e9) return `${(num / 1e9).toFixed(num >= 1e10 ? 0 : 1).replace(/\.0$/, '')}B`;
    if (num >= 1e6) return `${(num / 1e6).toFixed(num >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(num >= 1e4 ? 0 : 1).replace(/\.0$/, '')}K`;
    return num.toLocaleString();
  }
  return fallbackText || 'N/A';
}

function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function exportChannelsToCsv(channels, query) {
  const headers = [
    'Channel Name',
    'Handle',
    'Channel URL',
    'Country',
    'Channel Created',
    'Subscribers',
    'Avg Views',
    'Content Format',
    'Emails',
    'Email Source',
    'Social Media Links',
    'Videos (Last 60 Days)',
    'Total Views',
    'Total Videos',
    'Recent Video Titles',
    'Description'
  ];

  const rows = channels.map((ch) => [
    ch.name,
    ch.handle,
    ch.url,
    ch.country || '',
    ch.joinedDate || ch.joinedDateText || '',
    ch.subscriberCount ?? '',
    ch.avgViews ?? '',
    ch.contentFormat || 'Unknown',
    (ch.emails || []).join(' | '),
    ch.emailSource || '',
    (ch.socialLinks || []).map((s) => `${s.platform}: ${s.url}`).join(' | '),
    ch.videosLast2Months ?? 0,
    ch.viewCount ?? '',
    ch.videoCount ?? '',
    (ch.recentVideos || []).map((v) => `${v.title} (${formatShortDate(v.publishedAt)})`).join(' | '),
    (ch.description || '').replace(/\s+/g, ' ').trim()
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (query || 'youtube-channels')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  a.href = url;
  a.download = `${slug || 'youtube-channels'}-results.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Initialize initial chip bar state
updateMinVideosBadge();
renderFilterChips();
