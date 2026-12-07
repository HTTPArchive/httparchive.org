// Sets sitemap lastmod and JSON-LD datePublished/dateModified from live production state.
// Run after `astro build`, before deploying:
//   node tools/generate/lastmod.mjs [--summary=<file>] [--offline]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SITE = 'https://httparchive.org';
const STATE = 'sitemap-lastmod.json';
const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SEED_PATH = path.join(import.meta.dirname, 'lastmod-seed.json');
const EXCLUDED_PATHS = new Set([
  '/reports/cwv-tech',
  '/reports/techreport/category',
  '/reports/techreport/comparison',
  '/reports/techreport/drilldown',
  '/reports/techreport/tech',
]);

const args = process.argv.slice(2);
const summaryFile = args.find((a) => a.startsWith('--summary='))?.split('=')[1];
const previewBase = args.find((a) => a.startsWith('--preview-base='))?.split('=')[1]?.replace(/\/$/, '');
const offline = args.includes('--offline');
const today = new Date().toISOString().slice(0, 10);

/**
 * Load the live sitemap-lastmod.json state, falling back to the local seed on 404 or --offline.
 * @param {boolean} isOffline
 * @returns {Promise<Record<string, { hash: string, published: string, lastmod: string }>>}
 */
async function loadLiveState(isOffline) {
  if (isOffline) {
    return existsSync(SEED_PATH) ? JSON.parse(readFileSync(SEED_PATH, 'utf8')) : {};
  }
  const res = await fetch(`${SITE}/${STATE}?t=${Date.now()}`);
  if (res.ok) return res.json();
  if (res.status === 404 && existsSync(SEED_PATH)) {
    return JSON.parse(readFileSync(SEED_PATH, 'utf8'));
  }
  // Never fall back to "everything changed today": that would make every lastmod meaningless.
  throw new Error(`${SITE}/${STATE}: HTTP ${res.status}`);
}

/**
 * Recursively find all index.html pages in dist/ and return canonical URL paths.
 * @param {string} dir
 * @returns {string[]}
 */
function discoverPaths(dir) {
  const paths = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      paths.push(...discoverPaths(fullPath));
    } else if (entry.name === 'index.html') {
      const rel = path.relative(DIST_DIR, dir).replace(/\\/g, '/');
      const pagePath = rel === '' ? '/' : `/${rel}`;
      if (!EXCLUDED_PATHS.has(pagePath)) {
        paths.push(pagePath);
      }
    }
  }
  return paths.sort((a, b) => a.localeCompare(b));
}

/**
 * Compute a content-only SHA-256 fingerprint (16 hex chars) for a built page.
 * @param {string} pagePath
 * @returns {string}
 */
export function fingerprint(pagePath) {
  if (pagePath === '/docs' || pagePath.startsWith('/docs/')) {
    const mdPath = path.join(DIST_DIR, `${pagePath.slice(1)}.md`);
    const content = readFileSync(mdPath, 'utf8').replace(/\/_astro\/[^"'\s)]+/g, '/_astro/ASSET');
    return createHash('sha256').update(content).digest('hex').slice(0, 16);
  }
  const htmlPath = path.join(
    DIST_DIR,
    pagePath === '/' ? 'index.html' : path.join(pagePath.slice(1), 'index.html'),
  );
  const html = readFileSync(htmlPath, 'utf8');
  const mainMatch = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/);
  if (!mainMatch) {
    throw new Error(`Missing <main> element in ${htmlPath}`);
  }
  const normalized = mainMatch[0]
    .replace(/\/_astro\/[^"'\s)]+/g, '/_astro/ASSET')
    .replace(/data-astro-cid-[a-z0-9]+/g, 'data-astro-cid');
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

/**
 * Patch datePublished and dateModified in the built page's JSON-LD script.
 * @param {string} pagePath
 * @param {{ published: string, lastmod: string }} entry
 */
function patchJsonLd(pagePath, entry) {
  const htmlPath = path.join(
    DIST_DIR,
    pagePath === '/' ? 'index.html' : path.join(pagePath.slice(1), 'index.html'),
  );
  const html = readFileSync(htmlPath, 'utf8');
  let modified = false;
  const updated = html.replace(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    (full, rawJson) => {
      const data = JSON.parse(rawJson);
      data.datePublished = `${entry.published}T00:00:00.000Z`;
      data.dateModified = `${entry.lastmod}T00:00:00.000Z`;
      modified = true;
      return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    },
  );
  if (modified) {
    writeFileSync(htmlPath, updated);
  }
}

async function main() {
  const live = await loadLiveState(offline);
  const paths = discoverPaths(DIST_DIR);

  const state = Object.fromEntries(
    paths.map((pagePath) => {
      const hash = fingerprint(pagePath);
      const prev = live[pagePath];
      if (prev?.hash === hash) {
        return [pagePath, { hash, published: prev.published, lastmod: prev.lastmod }];
      }
      if (prev) {
        return [pagePath, { hash, published: prev.published || today, lastmod: today }];
      }
      return [pagePath, { hash, published: today, lastmod: today }];
    }),
  );

  writeFileSync(path.join(DIST_DIR, STATE), `${JSON.stringify(state, null, 2)}\n`);

  const urlsXml = paths
    .map(
      (pagePath) =>
        `  <url>\n    <loc>${SITE}${pagePath}</loc>\n    <lastmod>${state[pagePath].lastmod}</lastmod>\n  </url>`,
    )
    .join('\n');
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;
  writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml);

  rmSync(path.join(DIST_DIR, 'sitemap-index.xml'), { force: true });
  rmSync(path.join(DIST_DIR, 'sitemap-0.xml'), { force: true });

  for (const [pagePath, entry] of Object.entries(state)) {
    patchJsonLd(pagePath, entry);
  }

  const changed = paths.filter((p) => live[p] && live[p].hash !== state[p].hash);
  const added = paths.filter((p) => !live[p]);
  const removed = Object.keys(live).filter((p) => !(p in state));
  console.log(
    `Sitemap lastmod: ${changed.length} changed, ${added.length} new, ${removed.length} removed of ${paths.length} pages.`,
  );

  if (summaryFile) {
    const list = (title, ps, base) =>
      ps.length ? [`**${title}**`, '', ...ps.map((p) => `- [${p}](${base}${p})`), ''] : [];
    const total = changed.length + added.length;
    const body =
      total + removed.length
        ? [
            `**Sitemap lastmod:** ${total === 1 ? '1 page gets' : `${total} pages get`} a new date when this is deployed` +
              `${removed.length ? `, ${removed.length} leave the sitemap` : ''}.`,
            '',
            '<details><summary>Pages</summary>',
            '',
            ...list('Changed', changed, previewBase || SITE),
            ...list('New', added, previewBase || SITE),
            ...list('Removed', removed, SITE),
            '</details>',
          ]
        : ['**Sitemap lastmod:** no page content changed; every lastmod stays as it is.'];
    writeFileSync(summaryFile, `${body.join('\n')}\n`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
