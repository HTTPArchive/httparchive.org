import { Constants } from '../utils/constants.js';
import { SpatialIndex } from './spatialIndex.js';
import { Viewport } from './viewport.js';
import { IconLoader } from './iconLoader.js';
import { LandscapeRenderer } from './renderer.js';
import { LandscapeTooltip } from './tooltip.js';
import { buildLandscapeData, CWV_TIER_MAP } from './layout.js';

async function boot() {
  const canvas = document.getElementById('landscape-canvas');
  const stage = document.getElementById('landscape-stage');
  const tooltipEl = document.getElementById('landscape-tooltip');
  const loadingEl = document.getElementById('landscape-loading');
  const legendEl = document.getElementById('landscape-legend');
  const searchInput = document.getElementById('landscape-search');
  const searchResults = document.getElementById('landscape-search-results');
  const statsEl = document.getElementById('landscape-meta-stats');
  const groupSelect = document.getElementById('landscape-group-filter');
  const colorCwvBtn = document.getElementById('color-mode-cwv');
  const colorGroupBtn = document.getElementById('color-mode-group');
  const scrollHintEl = document.getElementById('landscape-scroll-hint');

  if (!canvas || !stage) return;

  let data;
  try {
    const [landscapeRes, techApiRes] = await Promise.all([
      fetch(`${Constants.apiBase}/static/reports/tech_report_landscape.json`),
      fetch(`${Constants.apiBase}/technologies`),
    ]);
    if (!landscapeRes.ok) {
      throw new Error(`Landscape data unavailable (${landscapeRes.status})`);
    }
    const [landscapeRows, techApiRows] = await Promise.all([
      landscapeRes.json(),
      techApiRes.ok ? techApiRes.json() : Promise.resolve([]),
    ]);
    data = buildLandscapeData(landscapeRows, techApiRows);
  } catch (err) {
    if (loadingEl) {
      loadingEl.textContent = 'Unable to load technology landscape data.';
    }
    throw err;
  }

  const { meta, nodes, edges } = data;

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const groupColorMap = new Map(meta.groups.map((g) => [g.id, g.color]));

  const adjacency = new Map(
    nodes.map((n) => [n.id, { implies: [], requires: [], impliedBy: [], requiredBy: [] }])
  );
  for (const e of edges) {
    if (e.type === 'implies') {
      adjacency.get(e.s)?.implies.push(e.t);
      adjacency.get(e.t)?.impliedBy.push(e.s);
    } else {
      adjacency.get(e.s)?.requires.push(e.t);
      adjacency.get(e.t)?.requiredBy.push(e.s);
    }
  }

  const spatial = new SpatialIndex(100);
  spatial.build(nodes);

  const viewport = new Viewport();
  const renderer = new LandscapeRenderer(canvas);
  renderer.resize();
  viewport.fitToBounds(meta.worldWidth, meta.worldHeight, renderer.viewW, renderer.viewH);

  let dirty = true;
  const requestRender = () => {
    dirty = true;
  };

  const iconLoader = new IconLoader(() => requestRender());
  iconLoader.preloadTop(nodes, 120);
  iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);

  const state = {
    meta,
    nodes,
    edges,
    nodeById,
    groupColorMap,
    viewport,
    iconLoader,
    activeGroup: null,
    activeCwvTier: null,
    colorMode: 'cwv',
    hoveredNode: null,
    selectedNode: null,
    neighborSet: new Set(),
    showImplies: true,
    showRequires: true,
    hoverOnlyLinks: true,
  };

  function matchesFilters(node) {
    if (
      state.activeGroup &&
      !(node.groups ? node.groups.includes(state.activeGroup) : node.group === state.activeGroup)
    ) {
      return false;
    }
    if (state.activeCwvTier && node.cwvTier !== state.activeCwvTier) {
      return false;
    }
    return true;
  }

  function updateNeighbors() {
    state.neighborSet.clear();
    const focus = state.selectedNode || state.hoveredNode;
    if (!focus) return;
    const adj = adjacency.get(focus.id);
    if (!adj) return;
    for (const id of [...adj.implies, ...adj.requires, ...adj.impliedBy, ...adj.requiredBy]) {
      state.neighborSet.add(id);
    }
  }

  function syncUrl() {
    const url = new URL(window.location.href);
    if (state.selectedNode) url.searchParams.set('tech', state.selectedNode.name);
    else url.searchParams.delete('tech');
    if (state.activeGroup) url.searchParams.set('group', state.activeGroup);
    else url.searchParams.delete('group');
    if (state.colorMode === 'group') url.searchParams.set('color', 'group');
    else url.searchParams.delete('color');
    if (state.activeCwvTier) url.searchParams.set('cwv', state.activeCwvTier);
    else url.searchParams.delete('cwv');
    history.replaceState(null, '', url.pathname + url.search);
  }

  const tooltip = new LandscapeTooltip(tooltipEl, {
    onSelectTechName: (name) => {
      const target = nodeById.get(name);
      if (target) focusAndPinNode(target);
    },
    onClose: () => {
      state.selectedNode = null;
      updateNeighbors();
      syncUrl();
      requestRender();
    },
  });

  function showTooltipFor(node, pinned) {
    const screen = viewport.worldToScreen(node.x, node.y);
    const rect = stage.getBoundingClientRect();
    tooltip.show(
      node,
      adjacency.get(node.id),
      groupColorMap,
      meta.totalNodes,
      screen.x,
      screen.y,
      rect,
      pinned,
      state.colorMode
    );
  }

  function focusAndPinNode(node) {
    state.selectedNode = node;
    state.hoveredNode = null;
    updateNeighbors();
    syncUrl();
    const targetScale = Math.max(viewport.scale, Math.min(2.2, 26 / node.r));
    viewport.animateTo(
      node.x,
      node.y,
      targetScale,
      renderer.viewW,
      renderer.viewH,
      () => {
        requestRender();
        iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
      },
      () => {
        showTooltipFor(node, true);
      }
    );
  }

  // Populate header stats, group select, & dynamic legend
  if (statsEl) {
    statsEl.textContent = `${meta.totalNodes.toLocaleString()} technologies (≥1,000 origins) · sized by mobile adoption, colored by Good CWV % · Crawl ${meta.date}`;
  }

  if (groupSelect) {
    for (const g of meta.groups) {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = `${g.name} (${g.matchCount ?? g.count})`;
      groupSelect.appendChild(opt);
    }
    groupSelect.addEventListener('change', () => {
      state.activeGroup = groupSelect.value || null;
      if (state.colorMode === 'group') renderLegend();
      syncUrl();
      requestRender();
    });
  }

  function renderLegend() {
    if (!legendEl) return;
    if (state.colorMode === 'cwv') {
      const tiers = (meta.cwvTiers || []).filter((t) => t.count > 0);
      legendEl.innerHTML = tiers
        .map(
          (t) => `
        <button type="button" class="legend-pill${state.activeCwvTier === t.id ? ' is-active' : ''}" data-cwv-tier="${t.id}">
          <span class="legend-dot" style="background-color: ${t.color};"></span>
          <span>${t.label}</span>
          <small>${t.count}</small>
        </button>`
        )
        .join('');
    } else {
      legendEl.innerHTML = meta.groups
        .map(
          (g) => `
        <button type="button" class="legend-pill${state.activeGroup === g.id ? ' is-active' : ''}" data-group="${g.id}">
          <span class="legend-dot" style="background-color: ${g.color};"></span>
          <span>${g.name}</span>
          <small>${g.matchCount ?? g.count}</small>
        </button>`
        )
        .join('');
    }
  }

  if (legendEl) {
    renderLegend();
    legendEl.addEventListener('click', (e) => {
      const cwvBtn = e.target.closest('[data-cwv-tier]');
      if (cwvBtn) {
        const tier = cwvBtn.getAttribute('data-cwv-tier');
        state.activeCwvTier = state.activeCwvTier === tier ? null : tier;
        renderLegend();
        syncUrl();
        requestRender();
        return;
      }
      const groupBtn = e.target.closest('[data-group]');
      if (groupBtn) {
        const group = groupBtn.getAttribute('data-group');
        state.activeGroup = state.activeGroup === group ? null : group;
        if (groupSelect) groupSelect.value = state.activeGroup || '';
        renderLegend();
        syncUrl();
        requestRender();
      }
    });
  }

  function setColorMode(mode) {
    state.colorMode = mode;
    if (mode === 'group') {
      state.activeCwvTier = null;
    }
    colorCwvBtn?.classList.toggle('is-active', mode === 'cwv');
    colorCwvBtn?.setAttribute('aria-pressed', String(mode === 'cwv'));
    colorGroupBtn?.classList.toggle('is-active', mode === 'group');
    colorGroupBtn?.setAttribute('aria-pressed', String(mode === 'group'));
    renderLegend();
    syncUrl();
    if (state.selectedNode) {
      showTooltipFor(state.selectedNode, true);
    }
    requestRender();
  }

  colorCwvBtn?.addEventListener('click', () => setColorMode('cwv'));
  colorGroupBtn?.addEventListener('click', () => setColorMode('group'));

  // Search combobox
  if (searchInput && searchResults) {
    const renderSearch = (query) => {
      const q = query.trim().toLowerCase();
      if (!q) {
        searchResults.classList.add('hidden');
        searchResults.innerHTML = '';
        return;
      }
      const matches = nodes
        .filter((n) => n.name.toLowerCase().includes(q) || n.categories.some((c) => c.toLowerCase().includes(q)))
        .slice(0, 12);

      if (matches.length === 0) {
        searchResults.innerHTML = '<div class="search-empty">No matching technologies ≥1,000 origins</div>';
      } else {
        searchResults.innerHTML = matches
          .map((n) => {
            const dotColor =
              state.colorMode === 'cwv'
                ? CWV_TIER_MAP.get(n.cwvTier)?.color || '#64748b'
                : groupColorMap.get(n.group);
            const sub =
              n.cwv !== null && n.cwv !== undefined
                ? `${n.cwv}% CWV · ${n.origins.toLocaleString()}`
                : n.origins.toLocaleString();
            return `
          <button type="button" class="search-item" data-tech="${n.id}">
            <span class="legend-dot" style="background-color: ${dotColor};"></span>
            <span class="search-name">${n.name}</span>
            <small>${sub}</small>
          </button>`;
          })
          .join('');
      }
      searchResults.classList.remove('hidden');
    };

    searchInput.addEventListener('input', () => renderSearch(searchInput.value));
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim()) renderSearch(searchInput.value);
    });
    searchResults.addEventListener('click', (e) => {
      const item = e.target.closest('[data-tech]');
      if (!item) return;
      const node = nodeById.get(item.getAttribute('data-tech'));
      if (node) {
        searchInput.value = node.name;
        searchResults.classList.add('hidden');
        focusAndPinNode(node);
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.landscape-search-wrap')) {
        searchResults.classList.add('hidden');
      }
    });
  }

  // Zoom controls

  document.getElementById('zoom-in')?.addEventListener('click', () => {
    viewport.zoomAt(renderer.viewW / 2, renderer.viewH / 2, 1.35);
    iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
    requestRender();
  });
  document.getElementById('zoom-out')?.addEventListener('click', () => {
    viewport.zoomAt(renderer.viewW / 2, renderer.viewH / 2, 0.74);
    iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
    requestRender();
  });
  document.getElementById('zoom-reset')?.addEventListener('click', () => {
    viewport.fitToBounds(meta.worldWidth, meta.worldHeight, renderer.viewW, renderer.viewH);
    iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
    requestRender();
  });

  // Pointer pan / hover / click
  let isDragging = false;
  let dragMoved = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    dragMoved = false;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (isDragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      viewport.panBy(dx, dy);
      if (state.selectedNode) {
        const s = viewport.worldToScreen(state.selectedNode.x, state.selectedNode.y);
        tooltip.position(s.x, s.y, rect);
      }
      iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
      requestRender();
      return;
    }

    const w = viewport.screenToWorld(sx, sy);
    const hit = spatial.hitTest(w.x, w.y, matchesFilters);
    if (hit !== state.hoveredNode) {
      state.hoveredNode = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      if (!state.selectedNode) {
        updateNeighbors();
        requestRender();
      }
    }

    if (!state.selectedNode) {
      if (hit) {
        tooltip.show(
          hit,
          adjacency.get(hit.id),
          groupColorMap,
          meta.totalNodes,
          sx,
          sy,
          rect,
          false,
          state.colorMode
        );
      } else {
        tooltip.hide();
      }
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!isDragging) return;
    isDragging = false;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!dragMoved) {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const w = viewport.screenToWorld(sx, sy);
      const hit = spatial.hitTest(w.x, w.y, matchesFilters);
      if (hit) {
        state.selectedNode = hit;
        updateNeighbors();
        syncUrl();
        showTooltipFor(hit, true);
      } else if (state.selectedNode) {
        state.selectedNode = null;
        updateNeighbors();
        syncUrl();
        tooltip.hide();
      }
      requestRender();
    }
  });

  let scrollHintTimer = null;
  function showScrollHint() {
    if (!scrollHintEl) return;
    scrollHintEl.classList.remove('hidden');
    clearTimeout(scrollHintTimer);
    scrollHintTimer = setTimeout(() => {
      scrollHintEl.classList.add('hidden');
    }, 1600);
  }

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) {
        showScrollHint();
        return;
      }
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      viewport.zoomAt(sx, sy, factor);
      if (state.selectedNode) {
        const s = viewport.worldToScreen(state.selectedNode.x, state.selectedNode.y);
        tooltip.position(s.x, s.y, rect);
      }
      iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
      requestRender();
    },
    { passive: false }
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selectedNode) {
      state.selectedNode = null;
      updateNeighbors();
      syncUrl();
      tooltip.hide();
      requestRender();
    }
  });

  // Resize & Theme change listeners
  window.addEventListener('resize', () => {
    renderer.resize();
    iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
    requestRender();
  });

  const themeObserver = new MutationObserver(() => requestRender());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // Apply initial URL params (?group=, ?color=, ?cwv=, & ?tech=)
  const params = new URLSearchParams(window.location.search);
  const initColor = params.get('color');
  if (initColor === 'group') {
    setColorMode('group');
  }
  const initCwv = params.get('cwv');
  if (initCwv && CWV_TIER_MAP.has(initCwv) && state.colorMode === 'cwv') {
    state.activeCwvTier = initCwv;
    renderLegend();
  }
  const initGroup = params.get('group');
  if (initGroup && groupColorMap.has(initGroup)) {
    state.activeGroup = initGroup;
    if (groupSelect) groupSelect.value = initGroup;
    if (state.colorMode === 'group') renderLegend();
  }
  const initTech = params.get('tech');
  if (initTech && nodeById.has(initTech)) {
    focusAndPinNode(nodeById.get(initTech));
  }

  loadingEl?.classList.add('hidden');

  // Render loop (60fps when dirty)
  function tick() {
    if (dirty) {
      dirty = false;
      renderer.render(state);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

boot().catch((err) => {
  console.error('Failed to initialize Technology Landscape:', err);
});
