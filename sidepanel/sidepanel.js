const DATA_PATH = 'src/data/geolearnr.generated.json';
const WORLD_PATH = 'src/data/world.generated.json';
const STATE_STORAGE_KEY = 'geolearnr-state-v1';
const PERSIST_DEBOUNCE_MS = 200;
const MAX_VISIBLE_ITEMS = 400;
const PLACEHOLDER_IMAGE_TEXT = 'Kein Bild';
const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:']);
const COUNTRY_VIEWS = ['map', 'list'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const ZOOM_MAX = 10;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD_PX = 4;
const THEMES = ['system', 'dark', 'light'];
const SHARED_FILTER_IDS = new Set(['continents', 'countries']);

const THEME_LABELS = {
  system: 'System',
  dark: 'Dunkel',
  light: 'Hell',
};

const THEME_TITLES = {
  system: 'System-Farbschema wird verwendet',
  dark: 'Dunkles Farbschema wird verwendet',
  light: 'Helles Farbschema wird verwendet',
};

const COUNTRY_ALIASES = {
  'Åland': ['Aland'],
  Curaçao: ['Curacao'],
  Eswatini: ['Swaziland'],
  Macao: ['Macau'],
  Palestine: ['Palestine, State of', 'State of Palestine'],
  Réunion: ['Reunion'],
  'São Tomé and Príncipe': ['Sao Tome and Principe'],
  'United States Virgin Islands': ['Virgin Islands, U.S.', 'U.S. Virgin Islands'],
};

const state = {
  data: null,
  world: null,
  ready: false,
  activeElement: null,
  elementStates: {},
  theme: 'system',
};

const elements = {
  activeElementLabel: document.getElementById('activeElementLabel'),
  dataBadge: document.getElementById('dataBadge'),
  elementTabs: document.getElementById('elementTabs'),
  searchInput: document.getElementById('searchInput'),
  resetButton: document.getElementById('resetButton'),
  continentChips: document.getElementById('continentChips'),
  countryChips: document.getElementById('countryChips'),
  extraFilters: document.getElementById('extraFilters'),
  resultTitle: document.getElementById('resultTitle'),
  resultMeta: document.getElementById('resultMeta'),
  itemGrid: document.getElementById('itemGrid'),
  themeButton: document.getElementById('themeButton'),
  countryMap: document.getElementById('countryMap'),
  countryMapMessage: document.getElementById('countryMapMessage'),
  countryViewMapButton: document.getElementById('countryViewMapButton'),
  countryViewListButton: document.getElementById('countryViewListButton'),
};

let countryMapSvg = null;
let countryPathNodes = null;
let tooltipNode = null;
let zoomResetButton = null;
let zoomState = null;
let dragState = null;
let suppressNextClick = false;
let lastCountryCounts = null;
let persistTimer = null;
let lastPersistedJson = null;
let activeExtraFilterKey = null;

const extraFilterElements = new Map();

const storage = {
  async get(key) {
    if (globalThis.chrome?.storage?.local) {
      try {
        const result = await chrome.storage.local.get(key);
        return result?.[key] ?? null;
      } catch {
        return null;
      }
    }

    try {
      const raw = globalThis.localStorage?.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  async set(key, value) {
    if (globalThis.chrome?.storage?.local) {
      try {
        await chrome.storage.local.set({ [key]: value });
        return;
      } catch {
        // fall through
      }
    }

    try {
      globalThis.localStorage?.setItem(key, JSON.stringify(value));
    } catch {
      // ignore
    }
  },
};

function runtimeUrl(filePath) {
  if (globalThis.chrome?.runtime?.getURL) return chrome.runtime.getURL(filePath);
  return `../${filePath}`;
}

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return SAFE_URL_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function normalizeTheme(value) {
  return THEMES.includes(value) ? value : 'system';
}

function applyTheme() {
  state.theme = normalizeTheme(state.theme);
  if (state.theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = state.theme;
  elements.themeButton.textContent = `Theme: ${THEME_LABELS[state.theme]}`;
  elements.themeButton.title = THEME_TITLES[state.theme];
}

function cycleTheme() {
  const nextIndex = (THEMES.indexOf(normalizeTheme(state.theme)) + 1) % THEMES.length;
  state.theme = THEMES[nextIndex];
  applyTheme();
  schedulePersist();
}

function normalizeSearch(value) {
  return String(value ?? '')
    .toLocaleLowerCase('de')
    .replace(/ß/g, 'ss')
    .replace(/[-_]+/g, ' ')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCountryView(value) {
  return COUNTRY_VIEWS.includes(value) ? value : 'map';
}

function parseViewBox(value) {
  const [x, y, width, height] = String(value)
    .trim()
    .split(/\s+/)
    .map(Number);
  return { x, y, width, height };
}

function getDataset(key = state.activeElement) {
  return state.data?.elements?.[key] ?? null;
}

function getActiveDataset() {
  return getDataset();
}

function createElementState(dataset) {
  return {
    query: '',
    countryView: 'map',
    selected: Object.fromEntries(dataset.filters.map((filter) => [filter.id, new Set()])),
  };
}

function getElementState(key = state.activeElement) {
  const dataset = getDataset(key);
  if (!dataset) return null;
  if (!state.elementStates[key]) state.elementStates[key] = createElementState(dataset);
  return state.elementStates[key];
}

function getFilterSelection(filterId, key = state.activeElement) {
  const elementState = getElementState(key);
  if (!elementState) return new Set();
  if (!elementState.selected[filterId]) elementState.selected[filterId] = new Set();
  return elementState.selected[filterId];
}

function filterValuesForItem(item, filterId) {
  return Array.isArray(item._filters?.[filterId]) ? item._filters[filterId] : [];
}

function resolveImageSource(item) {
  if (item.image_path) return runtimeUrl(item.image_path);
  return safeExternalUrl(item.image_url);
}

function buildSearchText(item, dataset) {
  const filterValues = dataset.filters.flatMap((filter) => filterValuesForItem(item, filter.id));
  return normalizeSearch(
    [
      item.country,
      item.continent,
      item.image_url,
      item.maps_url,
      ...(item.maps_urls ?? []),
      ...filterValues,
      ...(item.text ?? []),
    ].join(' '),
  );
}

function prepareDataset(dataset) {
  dataset.filters ??= [];
  dataset.filter_values ??= {};
  dataset.items ??= [];
  dataset.item_count = dataset.items.length;
  dataset.extraFilters = dataset.filters.filter((filter) => !SHARED_FILTER_IDS.has(filter.id));

  for (const item of dataset.items) {
    item._filters = {};
    for (const filter of dataset.filters) {
      item._filters[filter.id] = Array.isArray(item[filter.id]) ? item[filter.id] : [];
    }
    item._continents = item._filters.continents ?? [];
    item._countries = item._filters.countries ?? [];
    item._searchText = buildSearchText(item, dataset);
    item._mapsHref = safeExternalUrl(item.maps_url);
    try {
      item._imageFileName = new URL(item.image_url).pathname.split('/').pop() || item.id;
    } catch {
      item._imageFileName = item.id;
    }
  }
}

function prepareDatasets() {
  for (const key of state.data.elements_order) prepareDataset(state.data.elements[key]);
}

function hasAny(values, selected) {
  if (selected.size === 0) return true;
  for (const value of values) if (selected.has(value)) return true;
  return false;
}

function hasAll(values, selected) {
  if (selected.size === 0) return true;
  for (const value of selected) if (!values.includes(value)) return false;
  return true;
}

function matchesSelection(values, selected, selectionMode) {
  return selectionMode === 'all' ? hasAll(values, selected) : hasAny(values, selected);
}

function computeRenderModel() {
  const dataset = getActiveDataset();
  const elementState = getElementState();
  const query = normalizeSearch(elementState.query);
  const matched = [];
  const counts = Object.fromEntries(dataset.filters.map((filter) => [filter.id, new Map()]));

  for (const item of dataset.items) {
    if (query && !item._searchText.includes(query)) continue;

    let fullMatch = true;
    for (const filter of dataset.filters) {
      if (!matchesSelection(filterValuesForItem(item, filter.id), getFilterSelection(filter.id), filter.selection)) {
        fullMatch = false;
        break;
      }
    }

    for (const filter of dataset.filters) {
      let matchesOtherFilters = true;
      for (const candidate of dataset.filters) {
        if (candidate.id === filter.id) continue;
        const selected = getFilterSelection(candidate.id);
        if (!matchesSelection(filterValuesForItem(item, candidate.id), selected, candidate.selection)) {
          matchesOtherFilters = false;
          break;
        }
      }
      if (!matchesOtherFilters) continue;
      for (const value of filterValuesForItem(item, filter.id)) {
        counts[filter.id].set(value, (counts[filter.id].get(value) ?? 0) + 1);
      }
    }

    if (fullMatch) matched.push(item);
  }

  return { matched, counts };
}

function makeChip({ label, count, active, onClick }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = active ? 'chip is-active' : 'chip';
  button.setAttribute('aria-pressed', active ? 'true' : 'false');

  const labelEl = document.createElement('span');
  labelEl.className = 'label';
  labelEl.textContent = label;
  button.append(labelEl);

  if (Number.isFinite(count)) {
    const countEl = document.createElement('span');
    const value = document.createElement('span');
    countEl.className = 'count';
    value.textContent = String(count);
    countEl.append(value);
    button.append(countEl);
  }

  button.addEventListener('click', onClick);
  return button;
}

function makeElementTab(key, dataset) {
  const active = key === state.activeElement;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = active ? 'switch-pill is-active' : 'switch-pill';
  button.setAttribute('role', 'tab');
  button.setAttribute('aria-selected', active ? 'true' : 'false');

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = dataset.label;
  button.append(label);

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = String(dataset.item_count);
  button.append(count);

  button.addEventListener('click', () => {
    if (state.activeElement === key) return;
    setActiveElement(key);
    schedulePersist();
  });

  return button;
}

function renderElementTabs() {
  const tabs = state.data.elements_order.map((key) => makeElementTab(key, getDataset(key)));
  elements.elementTabs.replaceChildren(...tabs);
}

function toggleSet(set, value) {
  if (set.has(value)) set.delete(value);
  else set.add(value);
}

function renderChipGroup(container, values, selectedSet, countMap) {
  const chips = [];
  for (const value of values) {
    const count = countMap.get(value) ?? 0;
    const active = selectedSet.has(value);
    if (count === 0 && !active) continue;
    chips.push(
      makeChip({
        label: value,
        count,
        active,
        onClick: () => {
          toggleSet(selectedSet, value);
          schedulePersist();
          render();
        },
      }),
    );
  }
  container.replaceChildren(...chips);
}

function buildItemCard(item, dataset) {
  const card = document.createElement('article');
  card.className = 'item-card';

  const media = document.createElement('div');
  media.className = 'item-media';

  const imageSource = resolveImageSource(item);
  if (imageSource) {
    const img = document.createElement('img');
    img.src = imageSource;
    img.alt = [dataset.label, item.country, item._imageFileName].filter(Boolean).join(' ');
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener(
      'error',
      () => {
        img.remove();
        const fallback = document.createElement('div');
        fallback.className = 'placeholder';
        fallback.textContent = PLACEHOLDER_IMAGE_TEXT;
        media.append(fallback);
      },
      { once: true },
    );
    media.append(img);
  } else {
    const fallback = document.createElement('div');
    fallback.className = 'placeholder';
    fallback.textContent = PLACEHOLDER_IMAGE_TEXT;
    media.append(fallback);
  }
  card.append(media);

  const body = document.createElement('div');
  body.className = 'item-body';

  const title = document.createElement('h3');
  title.textContent = item.country || dataset.label;
  body.append(title);

  const meta = document.createElement('p');
  meta.className = 'item-meta';
  meta.textContent = [item._continents.join(', '), item._imageFileName].filter(Boolean).join(' · ');
  body.append(meta);

  if ((item.text ?? []).length > 0) {
    const note = document.createElement('p');
    note.className = 'item-note';
    note.textContent = item.text.join(' · ');
    body.append(note);
  }

  const chips = document.createElement('div');
  chips.className = 'mini-chips';
  for (const filter of dataset.extraFilters) {
    for (const value of filterValuesForItem(item, filter.id)) {
      const chip = document.createElement('span');
      chip.className = filter.id === 'rarities' ? 'rarity' : '';
      chip.textContent = value;
      chips.append(chip);
    }
  }
  if (chips.childElementCount > 0) body.append(chips);

  if (item._mapsHref) {
    const actions = document.createElement('div');
    actions.className = 'item-actions';
    const maps = document.createElement('a');
    maps.href = item._mapsHref;
    maps.target = '_blank';
    maps.rel = 'noopener noreferrer';
    maps.textContent = 'Google Maps';
    actions.append(maps);
    body.append(actions);
  }

  card.append(body);
  return card;
}

function renderResults(matched) {
  const dataset = getActiveDataset();
  const visible = matched.slice(0, MAX_VISIBLE_ITEMS);
  elements.resultTitle.textContent = `${matched.length} Treffer`;
  elements.resultMeta.textContent =
    matched.length > visible.length
      ? `Zeige ${visible.length} von ${matched.length} ${dataset.label}. Suche oder Filter grenzen weiter ein.`
      : '';

  if (matched.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Keine Treffer passen zu dieser Kombination.';
    elements.itemGrid.replaceChildren(empty);
    return;
  }

  elements.itemGrid.replaceChildren(...visible.map((item) => buildItemCard(item, dataset)));
}

function buildExtraFilterBlocks() {
  const dataset = getActiveDataset();
  if (!dataset) return;
  if (activeExtraFilterKey === dataset.key) return;

  activeExtraFilterKey = dataset.key;
  extraFilterElements.clear();

  const blocks = dataset.extraFilters.map((filter) => {
    const block = document.createElement('div');
    block.className = 'filter-block';

    const head = document.createElement('div');
    head.className = 'filter-head';

    const title = document.createElement('h2');
    title.textContent = filter.label;
    head.append(title);

    const description = document.createElement('p');
    description.textContent = filter.description;
    head.append(description);

    const group = document.createElement('div');
    group.className = 'chip-group';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', filter.label);

    block.append(head, group);
    extraFilterElements.set(filter.id, group);
    return block;
  });

  elements.extraFilters.replaceChildren(...blocks);
}

function renderHeader() {
  const dataset = getActiveDataset();
  const elementState = getElementState();
  if (!dataset || !elementState) return;

  elements.activeElementLabel.textContent = dataset.label;
  elements.searchInput.placeholder = dataset.search_placeholder || 'Suchen...';
  elements.searchInput.setAttribute('aria-label', `${dataset.label} durchsuchen`);
  elements.searchInput.value = elementState.query;
  elements.dataBadge.textContent = `${dataset.label} · ${dataset.item_count} Bilder · ${dataset.filter_values.countries.length} Länder`;
}

function toggleCountry(name) {
  toggleSet(getFilterSelection('countries'), name);
  schedulePersist();
  render();
}

function buildWorldCountryLookup() {
  const lookup = new Map();

  const register = (name, info) => {
    if (!name) return;
    const key = normalizeSearch(name);
    const existing = lookup.get(key);
    if (!existing || (!existing.d && info.d)) lookup.set(key, { ...info, name });
  };

  for (const [name, info] of Object.entries(state.world?.countries ?? {})) {
    register(name, { d: info?.d ?? null, baseName: info?.baseName ?? name });
    if (info?.baseName) register(info.baseName, { d: info?.d ?? null, baseName: info.baseName });
  }

  for (const feature of state.world?.background ?? []) {
    if (feature?.name && feature?.d) register(feature.name, { d: feature.d, baseName: feature.name });
  }

  for (const [alias, candidates] of Object.entries(COUNTRY_ALIASES)) {
    for (const candidate of candidates) {
      const resolved = lookup.get(normalizeSearch(candidate));
      if (resolved?.d) {
        register(alias, resolved);
        break;
      }
    }
  }

  return lookup;
}

function collectRenderableCountryEntries() {
  const lookup = buildWorldCountryLookup();
  const allCountryNames = new Set();

  for (const key of state.data.elements_order) {
    for (const name of getDataset(key).filter_values.countries) allCountryNames.add(name);
  }

  return [...allCountryNames]
    .sort((left, right) => left.localeCompare(right))
    .map((name) => {
      const info = lookup.get(normalizeSearch(name));
      return info?.d ? [name, info] : null;
    })
    .filter(Boolean);
}

function buildCountryMap() {
  if (!state.world) {
    elements.countryMapMessage.textContent = 'Karte konnte nicht geladen werden.';
    return;
  }

  elements.countryMapMessage.remove();

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', state.world.view_box);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Klickbare Weltkarte');
  svg.classList.add('country-map-svg');

  const backgroundLayer = document.createElementNS(SVG_NS, 'g');
  backgroundLayer.setAttribute('class', 'country-map-background');
  for (const feature of state.world.background ?? []) {
    const node = document.createElementNS(SVG_NS, 'path');
    node.setAttribute('d', feature.d);
    backgroundLayer.append(node);
  }
  svg.append(backgroundLayer);

  const availableLayer = document.createElementNS(SVG_NS, 'g');
  availableLayer.setAttribute('class', 'country-map-available');

  countryPathNodes = new Map();

  for (const [name, info] of collectRenderableCountryEntries()) {
    const node = document.createElementNS(SVG_NS, 'path');
    node.setAttribute('d', info.d);
    node.setAttribute('class', 'country-map-country');
    node.dataset.country = name;
    node.setAttribute('tabindex', '0');
    node.setAttribute('role', 'button');
    attachCountryHandlers(node, name);
    availableLayer.append(node);
    countryPathNodes.set(name, node);
  }

  svg.append(availableLayer);

  tooltipNode = document.createElement('div');
  tooltipNode.className = 'country-map-tooltip';
  tooltipNode.hidden = true;

  const hint = document.createElement('div');
  hint.className = 'country-map-zoom-hint';
  hint.textContent = 'Scrollen zum Zoomen · Ziehen zum Verschieben';

  zoomResetButton = document.createElement('button');
  zoomResetButton.type = 'button';
  zoomResetButton.className = 'country-map-zoom-reset';
  zoomResetButton.textContent = 'Zoom zurücksetzen';
  zoomResetButton.hidden = true;
  zoomResetButton.addEventListener('click', (event) => {
    event.stopPropagation();
    resetZoom();
  });

  elements.countryMap.append(svg, tooltipNode, hint, zoomResetButton);
  countryMapSvg = svg;
  initZoomState();
  attachMapInteractions();
  applyViewBox();
}

function canToggleCountry(name) {
  const count = lastCountryCounts?.get(name) ?? 0;
  return count > 0 || getFilterSelection('countries').has(name);
}

function tooltipContent(name, count) {
  return count > 0 ? `${name} · ${count} Treffer` : name;
}

function showTooltip(event, name) {
  if (!tooltipNode) return;
  const count = lastCountryCounts?.get(name) ?? 0;
  tooltipNode.textContent = tooltipContent(name, count);
  tooltipNode.hidden = false;
  moveTooltip(event);
}

function moveTooltip(event) {
  if (!tooltipNode || tooltipNode.hidden) return;
  const rect = elements.countryMap.getBoundingClientRect();
  const offsetX = (event.clientX ?? 0) - rect.left + 12;
  const offsetY = (event.clientY ?? 0) - rect.top + 12;
  tooltipNode.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
}

function hideTooltip() {
  if (tooltipNode) tooltipNode.hidden = true;
}

function attachCountryHandlers(node, name) {
  node.addEventListener('click', (event) => {
    event.preventDefault();
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    if (!canToggleCountry(name)) return;
    toggleCountry(name);
  });

  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!canToggleCountry(name)) return;
      toggleCountry(name);
    }
  });

  node.addEventListener('pointerenter', (event) => showTooltip(event, name));
  node.addEventListener('pointermove', (event) => moveTooltip(event));
  node.addEventListener('pointerleave', hideTooltip);
  node.addEventListener('focus', (event) => showTooltip(event, name));
  node.addEventListener('blur', hideTooltip);
}

function initZoomState() {
  const base = parseViewBox(state.world.view_box);
  zoomState = {
    baseX: base.x,
    baseY: base.y,
    baseWidth: base.width,
    baseHeight: base.height,
    x: base.x,
    y: base.y,
    width: base.width,
    height: base.height,
  };
}

function clampView() {
  zoomState.width = Math.min(zoomState.width, zoomState.baseWidth);
  zoomState.height = Math.min(zoomState.height, zoomState.baseHeight);
  const maxX = zoomState.baseX + zoomState.baseWidth - zoomState.width;
  const maxY = zoomState.baseY + zoomState.baseHeight - zoomState.height;
  zoomState.x = Math.max(zoomState.baseX, Math.min(zoomState.x, maxX));
  zoomState.y = Math.max(zoomState.baseY, Math.min(zoomState.y, maxY));
}

function applyViewBox() {
  if (!countryMapSvg || !zoomState) return;
  countryMapSvg.setAttribute(
    'viewBox',
    `${zoomState.x} ${zoomState.y} ${zoomState.width} ${zoomState.height}`,
  );
  if (zoomResetButton) {
    const zoomed =
      zoomState.width < zoomState.baseWidth - 0.5 ||
      zoomState.height < zoomState.baseHeight - 0.5;
    zoomResetButton.hidden = !zoomed;
  }
}

function pointerToSvgCoords(event) {
  const rect = countryMapSvg.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return { x: zoomState.x, y: zoomState.y };

  const relX = (event.clientX - rect.left) / rect.width;
  const relY = (event.clientY - rect.top) / rect.height;
  return {
    x: zoomState.x + relX * zoomState.width,
    y: zoomState.y + relY * zoomState.height,
  };
}

function zoomBy(factor, pivot) {
  if (!zoomState) return;
  const minWidth = zoomState.baseWidth / ZOOM_MAX;
  const minHeight = zoomState.baseHeight / ZOOM_MAX;
  const newWidth = Math.max(minWidth, Math.min(zoomState.baseWidth, zoomState.width / factor));
  const newHeight = Math.max(minHeight, Math.min(zoomState.baseHeight, zoomState.height / factor));
  if (newWidth === zoomState.width && newHeight === zoomState.height) return;

  const realFactorX = zoomState.width / newWidth;
  const realFactorY = zoomState.height / newHeight;
  zoomState.x = pivot.x - (pivot.x - zoomState.x) / realFactorX;
  zoomState.y = pivot.y - (pivot.y - zoomState.y) / realFactorY;
  zoomState.width = newWidth;
  zoomState.height = newHeight;
  clampView();
  applyViewBox();
}

function resetZoom() {
  if (!zoomState) return;
  zoomState.x = zoomState.baseX;
  zoomState.y = zoomState.baseY;
  zoomState.width = zoomState.baseWidth;
  zoomState.height = zoomState.baseHeight;
  applyViewBox();
}

function attachMapInteractions() {
  if (!countryMapSvg) return;

  countryMapSvg.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
      zoomBy(factor, pointerToSvgCoords(event));
    },
    { passive: false },
  );

  countryMapSvg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragState = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startViewX: zoomState.x,
      startViewY: zoomState.y,
      moved: false,
    };
  });

  countryMapSvg.addEventListener('pointermove', (event) => {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const dx = event.clientX - dragState.startClientX;
    const dy = event.clientY - dragState.startClientY;
    if (!dragState.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      dragState.moved = true;
      countryMapSvg.classList.add('is-dragging');
      hideTooltip();
      try {
        countryMapSvg.setPointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    }

    const rect = countryMapSvg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    zoomState.x = dragState.startViewX - (dx / rect.width) * zoomState.width;
    zoomState.y = dragState.startViewY - (dy / rect.height) * zoomState.height;
    clampView();
    applyViewBox();
  });

  const endDrag = (event) => {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    suppressNextClick = dragState.moved;
    if (dragState.moved) {
      countryMapSvg.classList.remove('is-dragging');
      try {
        countryMapSvg.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    }
    dragState = null;
  };

  countryMapSvg.addEventListener('pointerup', endDrag);
  countryMapSvg.addEventListener('pointercancel', endDrag);
  countryMapSvg.addEventListener('dblclick', (event) => {
    event.preventDefault();
    resetZoom();
  });
}

function updateCountryMapState(counts) {
  if (!countryMapSvg) return;
  lastCountryCounts = counts;
  let max = 0;
  for (const count of counts.values()) if (count > max) max = count;

  for (const [name, node] of countryPathNodes) {
    const count = counts.get(name) ?? 0;
    const intensity = max > 0 ? count / max : 0;
    const active = getFilterSelection('countries').has(name);
    const unavailable = count === 0 && !active;
    node.classList.toggle('is-active', active);
    node.classList.toggle('is-unavailable', unavailable);
    node.style.setProperty('--country-intensity', intensity.toFixed(3));
    node.setAttribute('aria-label', tooltipContent(name, count));
    node.setAttribute('aria-pressed', active ? 'true' : 'false');
    node.setAttribute('aria-disabled', unavailable ? 'true' : 'false');
    node.setAttribute('tabindex', unavailable ? '-1' : '0');
  }
}

function setCountryView(view) {
  const elementState = getElementState();
  elementState.countryView = normalizeCountryView(view);
  elements.countryMap.hidden = elementState.countryView !== 'map';
  elements.countryChips.hidden = elementState.countryView !== 'list';
  elements.countryViewMapButton.classList.toggle('is-active', elementState.countryView === 'map');
  elements.countryViewListButton.classList.toggle('is-active', elementState.countryView === 'list');
  elements.countryViewMapButton.setAttribute(
    'aria-selected',
    elementState.countryView === 'map' ? 'true' : 'false',
  );
  elements.countryViewListButton.setAttribute(
    'aria-selected',
    elementState.countryView === 'list' ? 'true' : 'false',
  );
}

function render() {
  if (!state.ready) return;
  const dataset = getActiveDataset();
  const { matched, counts } = computeRenderModel();

  renderHeader();
  renderChipGroup(
    elements.continentChips,
    dataset.filter_values.continents ?? [],
    getFilterSelection('continents'),
    counts.continents,
  );
  renderChipGroup(
    elements.countryChips,
    dataset.filter_values.countries ?? [],
    getFilterSelection('countries'),
    counts.countries,
  );

  for (const filter of dataset.extraFilters) {
    const container = extraFilterElements.get(filter.id);
    if (!container) continue;
    renderChipGroup(
      container,
      dataset.filter_values[filter.id] ?? [],
      getFilterSelection(filter.id),
      counts[filter.id] ?? new Map(),
    );
  }

  updateCountryMapState(counts.countries);
  renderResults(matched);
}

function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persistState, PERSIST_DEBOUNCE_MS);
}

function snapshotForPersist() {
  return {
    activeElement: state.activeElement,
    theme: state.theme,
    elementStates: Object.fromEntries(
      state.data.elements_order.map((key) => {
        const elementState = getElementState(key);
        return [
          key,
          {
            query: elementState.query,
            countryView: elementState.countryView,
            selected: Object.fromEntries(
              Object.entries(elementState.selected).map(([filterId, values]) => [filterId, [...values]]),
            ),
          },
        ];
      }),
    ),
  };
}

function persistState() {
  const payload = snapshotForPersist();
  const json = JSON.stringify(payload);
  if (json === lastPersistedJson) return;
  lastPersistedJson = json;
  storage.set(STATE_STORAGE_KEY, payload);
}

async function restoreState() {
  state.activeElement = state.data.elements_order[0] ?? null;
  const saved = await storage.get(STATE_STORAGE_KEY);
  if (!saved || typeof saved !== 'object') {
    lastPersistedJson = JSON.stringify(snapshotForPersist());
    return;
  }

  if (typeof saved.activeElement === 'string' && getDataset(saved.activeElement)) {
    state.activeElement = saved.activeElement;
  }

  if (saved.elementStates && typeof saved.elementStates === 'object') {
    for (const key of state.data.elements_order) {
      const dataset = getDataset(key);
      const current = getElementState(key);
      const savedElement = saved.elementStates[key];
      if (!savedElement || typeof savedElement !== 'object') continue;

      if (typeof savedElement.query === 'string') current.query = savedElement.query;
      current.countryView = normalizeCountryView(savedElement.countryView);

      if (savedElement.selected && typeof savedElement.selected === 'object') {
        for (const filter of dataset.filters) {
          const savedValues = savedElement.selected[filter.id];
          if (Array.isArray(savedValues)) current.selected[filter.id] = new Set(savedValues);
        }
      }
    }
  }

  state.theme = normalizeTheme(saved.theme);
  lastPersistedJson = JSON.stringify(snapshotForPersist());
}

function syncActiveElementUi() {
  buildExtraFilterBlocks();
  renderElementTabs();
  setCountryView(getElementState().countryView);
  elements.searchInput.value = getElementState().query;
}

function setActiveElement(key) {
  if (!getDataset(key)) return;
  state.activeElement = key;
  syncActiveElementUi();
  render();
}

function bindEvents() {
  elements.searchInput.addEventListener('input', () => {
    const elementState = getElementState();
    elementState.query = elements.searchInput.value;
    schedulePersist();
    render();
  });

  elements.searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && elements.searchInput.value !== '') {
      event.preventDefault();
      elements.searchInput.value = '';
      getElementState().query = '';
      schedulePersist();
      render();
    }
  });

  elements.resetButton.addEventListener('click', () => {
    const dataset = getActiveDataset();
    const elementState = getElementState();
    elementState.query = '';
    for (const filter of dataset.filters) elementState.selected[filter.id].clear();
    elements.searchInput.value = '';
    schedulePersist();
    render();
    elements.searchInput.focus();
  });

  elements.themeButton.addEventListener('click', cycleTheme);

  elements.countryViewMapButton.addEventListener('click', () => {
    setCountryView('map');
    schedulePersist();
  });

  elements.countryViewListButton.addEventListener('click', () => {
    setCountryView('list');
    schedulePersist();
  });
}

async function fetchJson(filePath) {
  const response = await fetch(runtimeUrl(filePath));
  if (!response.ok) throw new Error(`${filePath}: ${response.status}`);
  return response.json();
}

async function loadWorld() {
  try {
    state.world = await fetchJson(WORLD_PATH);
  } catch (error) {
    console.warn('Welt-Karte konnte nicht geladen werden.', error);
    state.world = null;
  }
}

async function loadData() {
  try {
    const [data] = await Promise.all([fetchJson(DATA_PATH), loadWorld()]);
    state.data = data;
    prepareDatasets();
    await restoreState();
    applyTheme();
    syncActiveElementUi();
    buildCountryMap();
    bindEvents();
    state.ready = true;
    render();
  } catch (error) {
    elements.dataBadge.textContent = 'Fehler';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = error?.message ?? 'Unbekannter Fehler beim Laden der Daten.';
    elements.itemGrid.replaceChildren(empty);
  }
}

loadData();
