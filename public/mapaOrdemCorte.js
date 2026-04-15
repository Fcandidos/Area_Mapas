/**
 * mapaOrdemCorte.js — Módulo do mapa ORDEM DE CORTE
 * Polígonos coloridos pela coluna OC + filtros de fazenda e OC
 */

const MapaOrdemCorte = (function () {

  // ─── Paleta de cores para OC (gradiente verde → laranja → vermelho) ──────────
  const OC_PALETTE = [
    '#22c55e', '#2dd4bf', '#38bdf8', '#60a5fa', '#818cf8',
    '#a78bfa', '#c084fc', '#e879f9', '#f472b6', '#fb7185',
    '#f87171', '#ef4444', '#dc2626', '#b91c1c', '#991b1b',
    '#7f1d1d', '#854d0e', '#a16207', '#ca8a04', '#eab308',
    '#84cc16', '#4ade80', '#34d399', '#06b6d4', '#3b82f6',
    '#6366f1', '#8b5cf6', '#d946ef', '#f43f5e',
  ];

  // ─── Paleta neon para color picker ──────────────────────────────────────────
  const NEON_COLORS = [
    '#39ff14','#ff073a','#ff6b35','#fff01f','#0fffff',
    '#ff10f0','#bc13fe','#08f7fe','#fe53bb','#f5d300',
    '#00ff41','#ff4500','#ff69b4','#7fff00','#00bfff',
    '#ffffff','#aaaaaa','#4ade80','#facc15','#f87171',
  ];

  // Mapa gerado dinamicamente com base nos valores únicos de OC
  let ocColorMap = {};   // OC value → color string
  let ocSortedValues = []; // valores OC ordenados numericamente

  const COLOR_NONE = '#374151';

  const TILE_LAYERS = {
    escuro: {
      label: 'Escuro',
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
      options: { maxZoom: 20, opacity: 0.85 },
      filter: 'invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.9)',
    },
    ruas: {
      label: 'Ruas',
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
      options: { maxZoom: 20 },
      filter: '',
    },
    satelite: {
      label: 'Satélite',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: '© Esri, Maxar, Earthstar Geographics',
      options: { maxZoom: 19 },
      filter: '',
    },
    'satelite-ruas': {
      label: 'Satélite + Ruas',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: '© Esri, Maxar',
      options: { maxZoom: 19 },
      filter: '',
      overlay: {
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        attribution: '© Esri',
        options: { maxZoom: 19, opacity: 0.85 },
      },
    },
  };

  // ─── Estado ──────────────────────────────────────────────────────────────────
  const state = {
    map: null,
    geoLayer: null,
    labelsLayer: null,
    fazendaLayer: null,
    tileLayer: null,
    overlayLayer: null,
    currentStyle: 'satelite',
    allFeatures: [],
    dados2Map: {},      // KEY → registro Planilha2
    selectedFazenda: '',
    hiddenOCs: new Set(),    // OCs ocultas (lógica invertida)
    customColors: {},        // ocKey → cor customizada
    currentFiltered: [],     // cache da última lista filtrada
    lastUpdate: null,
    initialized: false,
    lastZoom: null,          // para zoom-aware labels
  };

  // ─── Gerar mapa de cores OC ──────────────────────────────────────────────────
  function buildOCColorMap(ocValues) {
    const numeric   = ocValues.filter(v => !isNaN(parseInt(v, 10))).sort((a, b) => parseInt(a) - parseInt(b));
    const nonNumeric = ocValues.filter(v => isNaN(parseInt(v, 10)));

    ocSortedValues = [...numeric, ...nonNumeric];
    ocColorMap = {};

    const n = numeric.length;
    numeric.forEach((oc, i) => {
      const hue = Math.round(120 - (i / Math.max(n - 1, 1)) * 120);
      const sat = 70 + Math.round((i / Math.max(n - 1, 1)) * 20);
      const lit = 42 + Math.round((i / Math.max(n - 1, 1)) * 8);
      ocColorMap[oc] = `hsl(${hue}, ${sat}%, ${lit}%)`;
    });

    nonNumeric.forEach((oc, i) => {
      ocColorMap[oc] = OC_PALETTE[i % OC_PALETTE.length];
    });
  }

  function getOCColor(oc) {
    if (!oc || oc.trim() === '') return COLOR_NONE;
    const key = oc.trim();
    return state.customColors[key] || ocColorMap[key] || COLOR_NONE;
  }

  // ─── Interior point — delegado ao LabelEngine (polylabel) ────────────────────
  function getInteriorPoint(coords) {
    if (!coords || coords.length < 3) return null;
    try {
      const result = polylabel([coords], 0.00001);
      return [result[1], result[0]];
    } catch {
      let lx = 0, ly = 0;
      for (const [x, y] of coords) { lx += x; ly += y; }
      const n = coords.length;
      return [ly / n, lx / n];
    }
  }

  // ─── Inicializar mapa ────────────────────────────────────────────────────────
  function init() {
    if (state.initialized) return;
    state.initialized = true;

    state.map = L.map('mapOrdemCorte', {
      center: [-19.3, -48.3],
      zoom: 10,
      zoomControl: true,
      attributionControl: true,
      renderer: L.canvas({ padding: 0.5 }),
    });

    state.labelsLayer  = L.layerGroup().addTo(state.map);
    state.fazendaLayer = L.layerGroup().addTo(state.map);

    // Zoom-aware labels: debounced + só recria quando zoom muda
    let _zoomDebounce = null;
    state.map.on('zoomend', () => {
      clearTimeout(_zoomDebounce);
      _zoomDebounce = setTimeout(() => {
        const z = state.map.getZoom();
        if (z !== state.lastZoom) {
          state.lastZoom = z;
          if (state.currentFiltered.length > 0) {
            state.labelsLayer.clearLayers();
            state.fazendaLayer.clearLayers();
            addLabels(state.currentFiltered);
          }
        }
      }, 80);
    });

    setMapStyle('satelite');
    setupMapStyleFilter();
    setupFilters();
    setupSidebarToggle();
    setupCollapsibleFilters('sidebarOC');
    setupZoomHint('mapOrdemCorte');

  }

  function invalidateSize() {
    if (state.map) state.map.invalidateSize();
  }

  // ─── Collapsible filters ─────────────────────────────────────────────────────
  function setupCollapsibleFilters(sidebarId) {
    const sb = document.getElementById(sidebarId);
    if (!sb) return;
    sb.querySelectorAll('.filter-section.collapsible .filter-label').forEach(label => {
      label.style.cursor = 'pointer';
      label.addEventListener('click', () => {
        label.closest('.filter-section').classList.toggle('collapsed');
      });
    });
  }

  // ─── Estilo de mapa ──────────────────────────────────────────────────────────
  function setMapStyle(key) {
    const cfg = TILE_LAYERS[key];
    if (!cfg) return;
    state.currentStyle = key;

    if (state.tileLayer)    { state.map.removeLayer(state.tileLayer);    state.tileLayer = null; }
    if (state.overlayLayer) { state.map.removeLayer(state.overlayLayer); state.overlayLayer = null; }

    const pane = state.map.getPane('tilePane');
    if (pane) pane.style.filter = cfg.filter || '';

    state.tileLayer = L.tileLayer(cfg.url, { attribution: cfg.attribution, ...cfg.options }).addTo(state.map);

    if (cfg.overlay) {
      state.overlayLayer = L.tileLayer(cfg.overlay.url, {
        attribution: cfg.overlay.attribution, ...cfg.overlay.options,
      }).addTo(state.map);
    }

    document.querySelectorAll('#mapStyleFiltersOC .map-style-chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === key);
    });
  }

  function setupMapStyleFilter() {
    const container = document.getElementById('mapStyleFiltersOC');
    if (!container) return;
    for (const [key, cfg] of Object.entries(TILE_LAYERS)) {
      const chip = document.createElement('button');
      chip.className = 'map-style-chip' + (key === state.currentStyle ? ' active' : '');
      chip.dataset.style = key;
      chip.textContent = cfg.label;
      chip.addEventListener('click', () => setMapStyle(key));
      container.appendChild(chip);
    }
  }

  // ─── Legenda flutuante interativa (dinâmica por OC) ──────────────────────────
  function buildLegendControl() {
    const LegendControl = L.Control.extend({
      options: { position: 'bottomright' },
      onAdd() {
        const div = L.DomUtil.create('div', 'map-legend-overlay');
        let collapsed = false;

        const header = L.DomUtil.create('div', 'map-legend-title', div);
        header.innerHTML = `
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/>
            <line x1="8" y1="18" x2="21" y2="18"/>
          </svg>
          Ordem de Corte (OC)
          <span class="legend-toggle-icon">▾</span>
        `;

        const body = L.DomUtil.create('div', 'map-legend-items', div);
        body.id = 'ocLegendBody';

        renderLegendItems(body);

        const rowNone = L.DomUtil.create('div', 'legend-item', body);
        rowNone.innerHTML = `<span class="legend-swatch" style="background:${COLOR_NONE};cursor:default"></span><span class="legend-label">Sem dado</span>`;

        header.addEventListener('click', () => {
          collapsed = !collapsed;
          body.style.display = collapsed ? 'none' : '';
          header.querySelector('.legend-toggle-icon').textContent = collapsed ? '▸' : '▾';
        });

        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        return div;
      },
    });
    return new LegendControl();
  }

  function renderLegendItems(container) {
    if (!container) return;
    const rows = container.querySelectorAll('.legend-item');
    rows.forEach((r, i) => { if (i < rows.length - 1) r.remove(); });

    for (const oc of ocSortedValues) {
      const color = getOCColor(oc);
      const row = document.createElement('div');
      row.className = 'legend-item';
      row.dataset.ocKey = oc;
      if (state.hiddenOCs.has(oc)) row.classList.add('hidden');

      // Toggle eye
      const toggleBtn = document.createElement('button');
      toggleBtn.className = 'legend-toggle' + (state.hiddenOCs.has(oc) ? ' off' : '');
      toggleBtn.title = 'Mostrar/ocultar';
      toggleBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      toggleBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (state.hiddenOCs.has(oc)) {
          state.hiddenOCs.delete(oc);
          row.classList.remove('hidden');
          toggleBtn.classList.remove('off');
        } else {
          state.hiddenOCs.add(oc);
          row.classList.add('hidden');
          toggleBtn.classList.add('off');
        }
        updateMap();
      });

      // Swatch — abre color picker global
      const swatch = document.createElement('span');
      swatch.className = 'legend-swatch';
      swatch.style.background = color;
      swatch.title = 'Alterar cor';
      swatch.addEventListener('click', ev => {
        ev.stopPropagation();
        window.openColorPicker(swatch, state.customColors[oc] || getOCColor(oc), newColor => {
          applyColor(oc, newColor, swatch);
        });
      });

      const lbl = document.createElement('span');
      lbl.className = 'legend-label';
      lbl.textContent = `OC ${oc}`;

      row.appendChild(toggleBtn);
      row.appendChild(swatch);
      row.appendChild(lbl);
      container.insertBefore(row, container.querySelector('.legend-item:last-child') || null);
    }
  }

  function applyColor(ocKey, color, swatch) {
    state.customColors[ocKey] = color;
    swatch.style.background = color;
    updateMapColors();
  }

  function updateMapColors() {
    if (state.geoLayer) {
      state.geoLayer.setStyle(f => styleFeature(f));
    }
  }

  // ─── Carregar dados ──────────────────────────────────────────────────────────
  async function loadData() {
    setStatus('loading', 'Carregando dados...');
    try {
      const [geoRes, dados2Res] = await Promise.all([
        fetch('/api/geojson'),
        fetch('/api/dados2'),
      ]);
      if (!geoRes.ok)    throw new Error('Falha ao carregar GeoJSON');
      if (!dados2Res.ok) throw new Error('Falha ao carregar dados Planilha2');

      const geojson = await geoRes.json();
      const dados2  = await dados2Res.json();

      state.dados2Map = {};
      const ocValues = new Set();

      for (const row of dados2) {
        const codigo = row.CODIGO || row['CÓDIGO'] || row['C\u00d3DIGO'] || '';
        const talhao = row.TALHAO || '';
        const key = `${codigo.trim()}_${talhao.trim()}`;
        row._key = key;
        row._codigo = codigo.trim();
        state.dados2Map[key] = row;
        if (row.OC && row.OC.trim() && row.OC.trim().toUpperCase() !== 'TOTAL') {
          ocValues.add(row.OC.trim());
        }
      }

      // Construir mapa de cores OC
      buildOCColorMap([...ocValues]);

      state.allFeatures = geojson.features || [];
      updateMap();
      updateSidebar();
      setStatus('ok', `${state.allFeatures.length.toLocaleString('pt-BR')} talhões carregados`);
      document.getElementById('loadingOverlayOC').classList.add('hidden');
      state.lastUpdate = new Date();
      updateTimestamp();

      // Adicionar/atualizar legenda
      if (state.legendControl) {
        state.map.removeControl(state.legendControl);
      }
      state.legendControl = buildLegendControl();
      state.legendControl.addTo(state.map);

    } catch (err) {
      console.error('[OrdemCorte] Erro ao carregar dados:', err);
      setStatus('error', 'Erro ao carregar — verifique o servidor');
      document.getElementById('loadingOverlayOC').classList.add('hidden');
    }
  }

  // ─── Renderizar polígonos ────────────────────────────────────────────────────
  function updateMap() {
    if (state.geoLayer) { state.map.removeLayer(state.geoLayer); state.geoLayer = null; }
    state.labelsLayer.clearLayers();
    state.fazendaLayer.clearLayers();

    const filtered = state.allFeatures.filter(feat => {
      const p = feat.properties;
      if (state.selectedFazenda && p.CODIGO !== state.selectedFazenda) return false;
      // hiddenOCs: excluir features cujo OC está na lista de ocultos
      if (state.hiddenOCs.size > 0) {
        const key  = `${(p.CODIGO || '').trim()}_${(p.TALHAO || '').trim()}`;
        const row  = state.dados2Map[key];
        const oc   = row ? (row.OC || '').trim() : '';
        if (state.hiddenOCs.has(oc)) return false;
      }
      return true;
    });

    // Salvar cache para reutilização em zoom-aware labels
    state.currentFiltered = filtered;
    state.lastZoom = state.map.getZoom();

    state.geoLayer = L.geoJSON({ type: 'FeatureCollection', features: filtered }, {
      style: feature => styleFeature(feature),
      onEachFeature: (feature, layer) => {
        layer.on({
          mouseover: e => { e.target.setStyle({ weight: 2.5, color: '#ffffff', fillOpacity: 0.75 }); e.target.bringToFront(); },
          mouseout:  () => state.geoLayer && state.geoLayer.resetStyle(layer),
          click:     e => onClickFeature(e, feature),
        });
      },
    }).addTo(state.map);

    addLabels(filtered);

    // Atualizar chips e legenda
    rebuildOCFilters();

    if (state.selectedFazenda && filtered.length > 0) {
      try {
        const bounds = state.geoLayer.getBounds();
        if (bounds.isValid()) state.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      } catch {}
    }
  }

  // Retorna os valores OC presentes na fazenda/filtro atual
  function getOCsForCurrentView() {
    const ocs = new Set();
    for (const row of Object.values(state.dados2Map)) {
      const codigo = (row.CODIGO || '').trim();
      if (state.selectedFazenda && codigo !== state.selectedFazenda) continue;
      const oc = (row.OC || '').trim();
      if (oc && oc.toUpperCase() !== 'TOTAL') ocs.add(oc);
    }
    const numeric    = [...ocs].filter(v => !isNaN(parseInt(v, 10))).sort((a, b) => parseInt(a) - parseInt(b));
    const nonNumeric = [...ocs].filter(v => isNaN(parseInt(v, 10)));
    return [...numeric, ...nonNumeric];
  }

  function styleFeature(feature) {
    const p = feature.properties;
    const key = `${(p.CODIGO || '').trim()}_${(p.TALHAO || '').trim()}`;
    const row = state.dados2Map[key];
    const oc  = row ? (row.OC || '').trim() : '';
    const color = getOCColor(oc);
    return { fillColor: color, fillOpacity: 0.45, color: '#3a2e10', weight: 1, opacity: 0.95 };
  }

  // ─── Labels de talhões e fazendas — motor profissional (zoom-aware) ──────────
  function addLabels(features) {
    const currentZoom = state.map.getZoom();
    const showTalhaoLabels = currentZoom >= 12;
    const fazendaBounds = new Map();

    for (const feat of features) {
      const p = feat.properties;
      const talhaoNum = p.TALHAO || '';

      // ── 1. Pole of inaccessibility via LabelEngine ───────────────────────────
      const center = LabelEngine.getPoleOfInaccessibility(feat);
      if (!center) continue;

      // ── 2. Área do bounding box para decisão de visibilidade ─────────────────
      const bboxArea = LabelEngine.getFeatureBBoxArea(feat);

      // ── 3. Label do talhão — zoom >= 12 + polígono grande o suficiente ───────
      if (talhaoNum && showTalhaoLabels && LabelEngine.shouldShowLabel(currentZoom, bboxArea)) {
        const fontSize = LabelEngine.getFontSize(currentZoom, bboxArea);
        const icon = LabelEngine.createTalhaoIcon(talhaoNum, fontSize);
        L.marker(center, { icon, interactive: false, zIndexOffset: 5 }).addTo(state.labelsLayer);
      }

      // ── 4. Acumular bounds da fazenda ────────────────────────────────────────
      if (p.CODIGO) {
        const latLng = L.latLng(center[0], center[1]);
        const key    = `${(p.CODIGO || '').trim()}_${(p.TALHAO || '').trim()}`;
        const row    = state.dados2Map[key];
        const nome   = (row && (row.NOME_FAZENDA || row.FAZENDA)) || p.NOME_FAZENDA || p.COD_NOME || '';

        if (fazendaBounds.has(p.CODIGO)) {
          fazendaBounds.get(p.CODIGO).bounds.extend(latLng);
          if (!fazendaBounds.get(p.CODIGO).nome && nome) fazendaBounds.get(p.CODIGO).nome = nome;
        } else {
          fazendaBounds.set(p.CODIGO, { bounds: L.latLngBounds(latLng, latLng), nome });
        }
      }
    }

    // ── 5. Label central por fazenda (sempre visível) ────────────────────────
    for (const [codigo, info] of fazendaBounds) {
      const center = info.bounds.getCenter();
      const nome   = info.nome || '';
      const icon = LabelEngine.createFazendaIcon(codigo, nome, currentZoom);
      L.marker([center.lat, center.lng], { icon, interactive: false, zIndexOffset: 20 }).addTo(state.fazendaLayer);
    }
  }

  function extractCoords(feat) {
    if (!feat.geometry) return null;
    const type = feat.geometry.type;
    if (type === 'Polygon') return feat.geometry.coordinates[0];
    if (type === 'MultiPolygon') return feat.geometry.coordinates[0][0];
    return null;
  }

  // ─── Click → popup ───────────────────────────────────────────────────────────
  function onClickFeature(e, feature) {
    const p   = feature.properties;
    const key = `${(p.CODIGO || '').trim()}_${(p.TALHAO || '').trim()}`;
    const row = state.dados2Map[key] || {};

    const oc        = (row.OC      || '—').trim();
    const fazenda   = row.FAZENDA  || row.NOME_FAZENDA || p.NOME_FAZENDA || '—';
    const estagio   = row.ESTAGIO  || p.ESTAGIO || '—';
    const area      = row.AREA     || p.AREA    || '—';
    const tonEst    = row.TON_EST  || '—';
    const unidade   = row.UNIDADE  || '—';
    const color     = getOCColor(oc !== '—' ? oc : '');

    const html = `
      <div class="popup-inner">
        <div class="popup-title">
          <span class="popup-stage-dot" style="background:${color}"></span>
          ${fazenda}
        </div>
        <div class="popup-row"><span class="popup-key">Código</span><span class="popup-val">${p.CODIGO || '—'}</span></div>
        <div class="popup-row"><span class="popup-key">Talhão</span><span class="popup-val">#${p.TALHAO || '—'}</span></div>
        <div class="popup-row">
          <span class="popup-key">OC</span>
          <span class="popup-val">
            <span class="popup-stage-badge" style="color:${color};border-color:${color}">OC ${oc}</span>
          </span>
        </div>
        <div class="popup-row"><span class="popup-key">Estágio</span><span class="popup-val">${estagio}</span></div>
        <div class="popup-row"><span class="popup-key">Área</span><span class="popup-val">${parseFloat(area || 0).toFixed(2)} ha</span></div>
        ${tonEst !== '—' ? `<div class="popup-row"><span class="popup-key">Ton. Estimada</span><span class="popup-val">${parseFloat(tonEst || 0).toFixed(1)} t</span></div>` : ''}
        <div class="popup-row"><span class="popup-key">Unidade</span><span class="popup-val" style="font-size:11px">${unidade}</span></div>
      </div>
    `;
    L.popup({ maxWidth: 280 }).setLatLng(e.latlng).setContent(html).openOn(state.map);
  }

  // ─── Sidebar ─────────────────────────────────────────────────────────────────
  function updateSidebar() {
    const fazendaMap = new Map();
    for (const row of Object.values(state.dados2Map)) {
      const codigo = (row.CODIGO || '').trim();
      if (codigo && !fazendaMap.has(codigo)) {
        fazendaMap.set(codigo, (row.NOME_FAZENDA || row.FAZENDA || codigo).trim());
      }
    }

    const sorted = [...fazendaMap.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    const select = document.getElementById('fazendaSelectOC');
    select.innerHTML = '<option value="">Todas as fazendas</option>';
    for (const [codigo, nome] of sorted) {
      const opt = document.createElement('option');
      opt.value = codigo;
      opt.textContent = `${codigo} — ${nome}`;
      select.appendChild(opt);
    }

    let totalArea = 0;
    for (const row of Object.values(state.dados2Map)) {
      totalArea += parseFloat(row.AREA || 0);
    }

    document.getElementById('statFeaturesOC').textContent = state.allFeatures.length.toLocaleString('pt-BR');
    document.getElementById('statFazendasOC').textContent  = fazendaMap.size.toLocaleString('pt-BR');
    document.getElementById('statOCsOC').textContent       = ocSortedValues.length.toLocaleString('pt-BR');
    document.getElementById('statAreaOC').textContent      = Math.round(totalArea).toLocaleString('pt-BR');

    rebuildOCFilters();
  }

  // Reconstrói chips com os OCs da visão/filtro atual — com toggle + color picker
  function rebuildOCFilters() {
    const visibleOCs = getOCsForCurrentView();
    const container  = document.getElementById('ocFiltersOC');
    if (!container) return;
    container.innerHTML = '';
    container.style.flexDirection = 'column';

    for (const oc of visibleOCs) {
      const color = getOCColor(oc);
      const item  = document.createElement('div');
      item.className = 'legend-item';
      item.dataset.ocKey = oc;
      if (state.hiddenOCs.has(oc)) item.classList.add('hidden');

      // Toggle eye
      const toggleBtn = document.createElement('button');
      toggleBtn.className = 'legend-toggle' + (state.hiddenOCs.has(oc) ? ' off' : '');
      toggleBtn.title = 'Mostrar/ocultar';
      toggleBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      toggleBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (state.hiddenOCs.has(oc)) {
          state.hiddenOCs.delete(oc);
          item.classList.remove('hidden');
          toggleBtn.classList.remove('off');
        } else {
          state.hiddenOCs.add(oc);
          item.classList.add('hidden');
          toggleBtn.classList.add('off');
        }
        updateMap();
      });

      // Swatch — abre color picker global
      const swatch = document.createElement('span');
      swatch.className = 'legend-swatch';
      swatch.style.background = color;
      swatch.title = 'Alterar cor';
      swatch.addEventListener('click', ev => {
        ev.stopPropagation();
        window.openColorPicker(swatch, state.customColors[oc] || getOCColor(oc), newColor => {
          applyColor(oc, newColor, swatch);
        });
      });

      const lbl = document.createElement('span');
      lbl.className = 'legend-label';
      lbl.textContent = `OC ${oc}`;

      item.appendChild(toggleBtn);
      item.appendChild(swatch);
      item.appendChild(lbl);
      container.appendChild(item);
    }

    // Atualizar legenda do mapa (bottom right)
    updateMapLegend(visibleOCs);
  }

  function updateMapLegend(visibleOCs) {
    const body = document.getElementById('ocLegendBody');
    if (!body) return;
    const rows = body.querySelectorAll('.legend-item');
    rows.forEach((r, i) => { if (i < rows.length - 1) r.remove(); });
    const lastRow = body.querySelector('.legend-item');
    for (const oc of visibleOCs) {
      const color = getOCColor(oc);
      const row = document.createElement('div');
      row.className = 'map-legend-row';
      row.innerHTML = `<span class="map-legend-swatch" style="background:${color}"></span><span>OC ${oc}</span>`;
      body.insertBefore(row, lastRow || null);
    }
  }

  function setupFilters() {
    const select = document.getElementById('fazendaSelectOC');
    const search = document.getElementById('searchInputOC');

    select.addEventListener('change', () => {
      state.selectedFazenda = select.value;
      updateMap();
    });

    search.addEventListener('input', () => {
      const q = search.value.toLowerCase().trim();
      select.querySelectorAll('option').forEach(opt => {
        if (!opt.value) { opt.style.display = ''; return; }
        opt.style.display = opt.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
      if (select.value) {
        const cur = select.querySelector(`option[value="${select.value}"]`);
        if (cur && cur.style.display === 'none') {
          select.value = '';
          state.selectedFazenda = '';
          updateMap();
        }
      }
    });
  }

  // ─── Sidebar toggle ──────────────────────────────────────────────────────────
  function setupSidebarToggle() {
    const sidebar   = document.getElementById('sidebarOC');
    const toggleBtn = document.getElementById('sidebarToggleOC');
    const openBtn   = document.getElementById('sidebarOpenBtnOC');

    toggleBtn.addEventListener('click', () => {
      sidebar.classList.add('collapsed');
      openBtn.classList.add('visible');
      setTimeout(() => state.map && state.map.invalidateSize(), 300);
    });

    openBtn.addEventListener('click', () => {
      sidebar.classList.remove('collapsed');
      openBtn.classList.remove('visible');
      setTimeout(() => state.map && state.map.invalidateSize(), 300);
    });
  }

  // ─── Utilitários de UI ───────────────────────────────────────────────────────
  function setStatus(type, msg) {
    const dot  = document.getElementById('statusDotOC');
    const text = document.getElementById('statusTextOC');
    if (dot)  dot.className = `status-dot ${type}`;
    if (text) text.textContent = msg;
  }

  function updateTimestamp() {
    if (!state.lastUpdate) return;
    const el = document.getElementById('updateTextOC');
    if (el) el.textContent = `Atualizado às ${state.lastUpdate.toLocaleTimeString('pt-BR')}`;
  }

  // ─── Indicador de zoom (hint "aproxime para ver números") ───────────────────
  function setupZoomHint(mapContainerId) {
    const container = document.getElementById(mapContainerId);
    if (!container) return;

    const hint = document.createElement('div');
    hint.className = 'zoom-label-hint';
    hint.textContent = '🔍 Aproxime para ver os números dos talhões';
    container.appendChild(hint);

    let hintTimer = null;

    function updateHint() {
      const z = state.map.getZoom();
      if (z < 12) {
        hint.classList.add('visible');
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => hint.classList.remove('visible'), 3500);
      } else {
        hint.classList.remove('visible');
      }
    }

    state.map.on('zoomend', updateHint);
    state.map.on('layeradd', () => {
      if (state.map.getZoom() < 12) {
        setTimeout(() => {
          hint.classList.add('visible');
          clearTimeout(hintTimer);
          hintTimer = setTimeout(() => hint.classList.remove('visible'), 4000);
        }, 1200);
        state.map.off('layeradd', arguments.callee);
      }
    });
  }

  // ─── API pública ─────────────────────────────────────────────────────────────
  return { init, loadData, invalidateSize };

})();
