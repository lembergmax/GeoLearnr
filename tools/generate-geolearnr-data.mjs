import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extensionRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(extensionRoot, '..');
const outputPath = path.join(extensionRoot, 'src', 'data', 'geolearnr.generated.json');
const existingDataPath = outputPath;

const CONTINENTS = new Set([
  'Africa',
  'Asia',
  'Europe',
  'North America',
  'Oceania',
  'South America',
]);

const FILTER_ID_BY_FOLDER = {
  Continent: 'continents',
  Property: 'properties',
  Position: 'positions',
  Rarity: 'rarities',
  Type: 'types',
};

const ELEMENT_DEFINITIONS = [
  {
    key: 'bollards',
    folder: 'Bollards',
    label: 'Bollards',
    search_placeholder: 'Suchen: Peru, Concrete, Wyoming...',
    filters: [
      {
        id: 'continents',
        label: 'Kontinent',
        description: 'Ein oder mehrere Zielräume.',
        selection: 'any',
      },
      {
        id: 'countries',
        label: 'Land',
        description: 'Klick auf ein Land oder wähle aus der Liste.',
        selection: 'any',
        ui: 'country',
      },
      {
        id: 'properties',
        label: 'Eigenschaften',
        description: 'Mehrere Eigenschaften müssen gemeinsam passen.',
        selection: 'all',
      },
      {
        id: 'rarities',
        label: 'Seltenheit',
        description: 'Common, Uncommon oder Rare.',
        selection: 'any',
      },
    ],
  },
  {
    key: 'rifts',
    folder: 'Rifts',
    label: 'Rifts',
    search_placeholder: 'Suchen: Botswana, Line, Nevada...',
    filters: [
      {
        id: 'continents',
        label: 'Kontinent',
        description: 'Ein oder mehrere Zielräume.',
        selection: 'any',
      },
      {
        id: 'countries',
        label: 'Land',
        description: 'Klick auf ein Land oder wähle aus der Liste.',
        selection: 'any',
        ui: 'country',
      },
      {
        id: 'types',
        label: 'Typ',
        description: 'Wähle den Rift-Typ.',
        selection: 'any',
      },
    ],
  },
  {
    key: 'sidewalks',
    folder: 'Sidewalks',
    label: 'Sidewalks',
    search_placeholder: 'Suchen: Latvia, Concrete, Yellow...',
    filters: [
      {
        id: 'continents',
        label: 'Kontinent',
        description: 'Ein oder mehrere Zielräume.',
        selection: 'any',
      },
      {
        id: 'countries',
        label: 'Land',
        description: 'Klick auf ein Land oder wähle aus der Liste.',
        selection: 'any',
        ui: 'country',
      },
      {
        id: 'properties',
        label: 'Eigenschaften',
        description: 'Mehrere Eigenschaften müssen gemeinsam passen.',
        selection: 'all',
      },
    ],
  },
  {
    key: 'post-boxes',
    folder: 'Post Boxes',
    label: 'Post Boxes',
    search_placeholder: 'Suchen: Japan, On Wall, Red...',
    filters: [
      {
        id: 'continents',
        label: 'Kontinent',
        description: 'Ein oder mehrere Zielräume.',
        selection: 'any',
      },
      {
        id: 'countries',
        label: 'Land',
        description: 'Klick auf ein Land oder wähle aus der Liste.',
        selection: 'any',
        ui: 'country',
      },
      {
        id: 'positions',
        label: 'Position',
        description: 'Wo sich der Briefkasten befindet.',
        selection: 'any',
      },
      {
        id: 'properties',
        label: 'Eigenschaften',
        description: 'Mehrere Eigenschaften müssen gemeinsam passen.',
        selection: 'all',
      },
    ],
  },
];

const ITEM_LINE_RE =
  /^(?<country>.+?)\s+!\[\]\((?<image>https?:\/\/[^)\s]+)\)(?:\s+\[Open in Google Maps\]\((?<maps>https?:\/\/[^)\s]+)\))?$/u;
const MAPS_LINE_RE = /^\[Open in Google Maps\]\((?<maps>https?:\/\/[^)\s]+)\)$/u;

const collator = new Intl.Collator('de', { sensitivity: 'base' });

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort(collator.compare);
}

function sanitizeText(value) {
  const cleaned = String(value ?? '').trim();
  if (!cleaned) return null;
  if (cleaned.includes('<iframe') || cleaned.includes('<script')) return null;
  return cleaned;
}

function makeId(elementKey, imageUrl) {
  const hash = crypto.createHash('sha1').update(`${elementKey}\0${imageUrl}`).digest('hex').slice(0, 12);
  return `geolearnr-${elementKey}-${hash}`;
}

async function readExistingImagePaths() {
  try {
    const raw = await fs.readFile(existingDataPath, 'utf8');
    const data = JSON.parse(raw);
    const mapping = new Map();
    const items = [];
    if (Array.isArray(data?.items)) items.push(...data.items);
    if (data?.elements && typeof data.elements === 'object') {
      for (const element of Object.values(data.elements)) {
        if (Array.isArray(element?.items)) items.push(...element.items);
      }
    }
    for (const item of items) {
      if (item?.image_url && item?.image_path) mapping.set(item.image_url, item.image_path);
    }
    return mapping;
  } catch {
    return new Map();
  }
}

function parseMarkdownItems(content) {
  const parsed = [];
  let currentContinent = null;
  let currentItem = null;

  const flushItem = () => {
    if (!currentItem) return;
    currentItem.text = uniqueSorted(currentItem.text);
    currentItem.maps_urls = uniqueSorted(currentItem.maps_urls);
    parsed.push(currentItem);
    currentItem = null;
  };

  for (const rawLine of content.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (CONTINENTS.has(line)) {
      flushItem();
      currentContinent = line;
      continue;
    }

    const itemMatch = line.match(ITEM_LINE_RE);
    if (itemMatch?.groups) {
      flushItem();
      currentItem = {
        country: itemMatch.groups.country.trim(),
        continent: currentContinent,
        image_url: itemMatch.groups.image,
        maps_urls: itemMatch.groups.maps ? [itemMatch.groups.maps] : [],
        text: [],
      };
      continue;
    }

    const mapsMatch = line.match(MAPS_LINE_RE);
    if (mapsMatch?.groups?.maps) {
      if (currentItem) currentItem.maps_urls.push(mapsMatch.groups.maps);
      continue;
    }

    if (currentItem) {
      const cleaned = sanitizeText(line);
      if (cleaned) currentItem.text.push(cleaned);
    }
  }

  flushItem();
  return parsed;
}

function emptyItemRecord(elementKey, imageUrl) {
  return {
    id: makeId(elementKey, imageUrl),
    element: elementKey,
    image_url: imageUrl,
    image_path: null,
    countries: [],
    continents: [],
    properties: [],
    positions: [],
    rarities: [],
    types: [],
    maps_urls: [],
    text: [],
    source_files: [],
  };
}

function addValues(target, values) {
  for (const value of values) if (value && !target.includes(value)) target.push(value);
}

async function buildElementDataset(definition, existingImagePaths) {
  const elementDir = path.join(repoRoot, definition.folder);
  const categoryDirs = (await fs.readdir(elementDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && FILTER_ID_BY_FOLDER[entry.name])
    .map((entry) => entry.name)
    .sort(collator.compare);

  const recordsByImage = new Map();
  let sourceRecordCount = 0;

  for (const categoryDir of categoryDirs) {
    const filterId = FILTER_ID_BY_FOLDER[categoryDir];
    const files = (await fs.readdir(path.join(elementDir, categoryDir), { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => entry.name)
      .sort(collator.compare);

    for (const fileName of files) {
      const absoluteFile = path.join(elementDir, categoryDir, fileName);
      const relativeFile = path.relative(repoRoot, absoluteFile).split(path.sep).join('/');
      const filterValue = path.basename(fileName, path.extname(fileName));
      const parsedItems = parseMarkdownItems(await fs.readFile(absoluteFile, 'utf8'));
      sourceRecordCount += parsedItems.length;

      for (const parsedItem of parsedItems) {
        const key = parsedItem.image_url;
        const record = recordsByImage.get(key) ?? emptyItemRecord(definition.key, key);
        record.image_path = record.image_path ?? existingImagePaths.get(parsedItem.image_url) ?? null;
        addValues(record.countries, [parsedItem.country]);
        addValues(record.continents, [parsedItem.continent]);
        addValues(record.maps_urls, parsedItem.maps_urls);
        addValues(record.text, parsedItem.text);
        addValues(record.source_files, [relativeFile]);
        if (filterId === 'continents') addValues(record.continents, [filterValue]);
        else addValues(record[filterId], [filterValue]);
        recordsByImage.set(key, record);
      }
    }
  }

  const items = [...recordsByImage.values()]
    .map((item) => {
      item.countries = uniqueSorted(item.countries);
      item.continents = uniqueSorted(item.continents);
      item.properties = uniqueSorted(item.properties);
      item.positions = uniqueSorted(item.positions);
      item.rarities = uniqueSorted(item.rarities);
      item.types = uniqueSorted(item.types);
      item.maps_urls = uniqueSorted(item.maps_urls);
      item.text = uniqueSorted(item.text);
      item.source_files = uniqueSorted(item.source_files);
      item.country = item.countries[0] ?? '';
      item.continent = item.continents[0] ?? '';
      item.maps_url = item.maps_urls[0] ?? null;
      return item;
    })
    .sort((left, right) => {
      return (
        collator.compare(left.country || '', right.country || '') ||
        collator.compare(left.image_url, right.image_url)
      );
    });

  const filterValues = {};
  for (const filter of definition.filters) {
    filterValues[filter.id] = uniqueSorted(items.flatMap((item) => item[filter.id] ?? []));
  }

  return {
    key: definition.key,
    label: definition.label,
    search_placeholder: definition.search_placeholder,
    source_record_count: sourceRecordCount,
    item_count: items.length,
    filters: definition.filters,
    filter_values: filterValues,
    items,
  };
}

async function main() {
  const existingImagePaths = await readExistingImagePaths();
  const elements = {};

  for (const definition of ELEMENT_DEFINITIONS) {
    elements[definition.key] = await buildElementDataset(definition, existingImagePaths);
  }

  const payload = {
    schema_version: 2,
    generated_at: new Date().toISOString(),
    elements_order: ELEMENT_DEFINITIONS.map((entry) => entry.key),
    element_count: ELEMENT_DEFINITIONS.length,
    elements,
  };

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
