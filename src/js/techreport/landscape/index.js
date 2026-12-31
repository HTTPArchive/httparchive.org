import { Constants } from '../utils/constants.js';
import { SpatialIndex } from './spatialIndex.js';
import { Viewport } from './viewport.js';
import { IconLoader } from './iconLoader.js';
import { LandscapeRenderer } from './renderer.js';
import { LandscapeTooltip } from './tooltip.js';
import { buildLandscapeData, computeMetricPositions, METRICS } from './layout.js';

async function boot() {
  const canvas = document.getElementById('landscape-canvas');
  const stage = document.getElementById('landscape-stage');
  const tooltipEl = document.getElementById('landscape-tooltip');
  const loadingEl = document.getElementById('landscape-loading');
  const legendEl = document.getElementById('landscape-legend');
  const searchInput = document.getElementById('landscape-search');
  const searchResults = document.getElementById('landscape-search-results');
  const statsEl = document.getElementById('landscape-meta-stats');
  const scrollHintEl = document.getElementById('landscape-scroll-hint');
  const metricButtons = [...document.querySelectorAll('[data-metric]')];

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

  const { meta, nodes, edges, initialPositions } = data;
  const layoutCache = new Map([['cwv', initialPositions]]);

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
  iconLoader.preloadTop(nodes, 220);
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
    metric: 'cwv',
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
    if (state.metric !== 'cwv') url.searchParams.set('metric', state.metric);
    else url.searchParams.delete('metric');
    history.replaceState(null, '', url.pathname + url.search);
  }

  function updateStatsText() {
    if (!statsEl) return;
    const metricInfo = METRICS[state.metric] || METRICS.cwv;
    statsEl.textContent = `${meta.totalNodes.toLocaleString()} technologies (≥1,000 origins) · X: ${metricInfo.axisLabel} · Y & size: mobile adoption · Crawl ${meta.date}`;
  }

  function clearSearch() {
    if (searchInput) searchInput.value = '';
    if (searchResults) {
      searchResults.classList.add('hidden');
      searchResults.innerHTML = '';
    }
  }

  const tooltip = new LandscapeTooltip(tooltipEl, {
    onSelectTechName: (name) => {
      const target = nodeById.get(name);
      if (target) focusAndPinNode(target);
    },
    onClose: () => {
      state.selectedNode = null;
      clearSearch();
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
      state.metric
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

  // Single-line borderless chart legend for category groups
  function renderLegend() {
    if (!legendEl) return;
    legendEl.innerHTML = meta.groups
      .map((g) => {
        const isActive = state.activeGroup === g.id;
        const isDimmed = Boolean(state.activeGroup && !isActive);
        const cls = `legend-item${isActive ? ' is-active' : ''}${isDimmed ? ' is-dimmed' : ''}`;
        return `
          <button type="button" class="${cls}" data-group="${g.id}" title="${g.name} (${g.matchCount ?? g.count} technologies)" aria-pressed="${isActive}">
            <span class="legend-dot" style="background-color: ${g.color};"></span>
            <span>${g.shortName || g.name}</span>
            ${isActive ? '<span class="legend-clear" aria-hidden="true">×</span>' : ''}
          </button>`;
      })
      .join('');
  }

  if (legendEl) {
    renderLegend();
    legendEl.addEventListener('click', (e) => {
      const groupBtn = e.target.closest('[data-group]');
      if (!groupBtn) return;
      const group = groupBtn.getAttribute('data-group');
      state.activeGroup = state.activeGroup === group ? null : group;
      renderLegend();
      syncUrl();
      requestRender();
    });
  }

  // X-axis metric switch (CWV | LCP | INP | CLS) with smooth animated transition
  let metricAnimFrame = null;
  function setMetric(nextMetric, animate = true) {
    if (!METRICS[nextMetric] || nextMetric === state.metric) return;
    state.metric = nextMetric;
    for (const btn of metricButtons) {
      const active = btn.getAttribute('data-metric') === nextMetric;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    updateStatsText();
    syncUrl();

    let targetPositions = layoutCache.get(nextMetric);
    if (!targetPositions) {
      targetPositions = computeMetricPositions(nodes, nextMetric);
      layoutCache.set(nextMetric, targetPositions);
    }

    if (metricAnimFrame !== null) {
      cancelAnimationFrame(metricAnimFrame);
      metricAnimFrame = null;
    }

    const finishTransition = () => {
      spatial.build(nodes);
      iconLoader.requestVisible(nodes, viewport, renderer.viewW, renderer.viewH);
      if (state.selectedNode) {
        showTooltipFor(state.selectedNode, true);
      }
      requestRender();
    };

    if (!animate) {
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].x = targetPositions[i].x;
        nodes[i].y = targetPositions[i].y;
      }
      finishTransition();
      return;
    }

    const startPositions = nodes.map((n) => ({ x: n.x, y: n.y }));
    const duration = 320;
    const startTime = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].x = startPositions[i].x + (targetPositions[i].x - startPositions[i].x) * ease;
        nodes[i].y = startPositions[i].y + (targetPositions[i].y - startPositions[i].y) * ease;
      }
      requestRender();
      if (t < 1) {
        metricAnimFrame = requestAnimationFrame(step);
      } else {
        metricAnimFrame = null;
        finishTransition();
      }
    };

    metricAnimFrame = requestAnimationFrame(step);
  }

  for (const btn of metricButtons) {
    btn.addEventListener('click', () => {
      const nextMetric = btn.getAttribute('data-metric');
      if (nextMetric) setMetric(nextMetric, true);
    });
  }

  updateStatsText();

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
            const dotColor = groupColorMap.get(n.group) || '#64748b';
            const metricVal = n[state.metric];
            const metricLabel = (METRICS[state.metric] || METRICS.cwv).label;
            const sub =
              metricVal !== null && metricVal !== undefined
                ? `${metricVal}% ${metricLabel} · ${n.origins.toLocaleString()}`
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
        if (!state.selectedNode || state.selectedNode.name !== searchInput.value) {
          clearSearch();
        }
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
          state.metric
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
        if (searchInput && searchInput.value !== hit.name) {
          clearSearch();
        }
        updateNeighbors();
        syncUrl();
        showTooltipFor(hit, true);
      } else if (state.selectedNode) {
        state.selectedNode = null;
        clearSearch();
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
      clearSearch();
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

  // Apply initial URL params (?metric=, ?group=, & ?tech=)
  const params = new URLSearchParams(window.location.search);
  const initMetric = params.get('metric');
  if (initMetric && METRICS[initMetric] && initMetric !== 'cwv') {
    setMetric(initMetric, false);
  }
  const initGroup = params.get('group');
  if (initGroup && groupColorMap.has(initGroup)) {
    state.activeGroup = initGroup;
    renderLegend();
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
