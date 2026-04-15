/**
 * mapaAreaGeral.js — Módulo do mapa AREA GERAL
 * Polígonos dos talhões coloridos por estágio + labels + filtros
 */

const MapaAreaGeral = (function () {

  // ─── Configuração de cores por estágio ──────────────────────────────────────
  const STAGE_CONFIG = {
    'PLANTIO ANO E MEIO':  { color: '#6ee7b7', label: 'Plantio Ano e Meio',   order: 0 },
    'EXPANSAO':            { color: '#818cf8', label: 'Expansão',              order: 1 },
    '1º CORTE ANO E MEIO': { color: '#4ade80', label: '1º Corte Ano e Meio',  order: 2 },
    '1º CORTE DE ANO':     { color: '#4ade80', label: '1º Corte de Ano',      order: 3 },
    '1º CORTE INVERNO':    { color: '#4ade80', label: '1º Corte Inverno',     order: 4 },
    '2º CORTE':            { color: '#a3e635', label: '2º Corte',             order: 5 },
    '3º CORTE':            { color: '#facc15', label: '3º Corte',             order: 6 },
    '4º CORTE':            { color: '#fb923c', label: '4º Corte',             order: 7 },
    '5º CORTE':            { color: '#f87171', label: '5º Corte',             order: 8 },
    '6º CORTE':            { color: '#ef4444', label: '6º Corte',             order: 9 },
    '7º CORTE':            { color: '#dc2626', label: '7º Corte',             order: 10 },
    '8º CORTE':            { color: '#991b1b', label: '8º Corte',             order: 11 },
    'ACIMA DE 8ºC':        { color: '#7f1d1d', label: 'Acima de 8º Corte',   order: 12 },
    'REFORMA':             { color: '#94a3b8', label: 'Reforma',              order: 13 },
    'REFORMA PLANTIO':     { color: '#64748b', label: 'Reforma + Plantio',    order: 14 },
  };
  const COLOR_NONE = '#374151';

  // ─── Paleta neon para color picker ──────────────────────────────────────────
  const NEON_COLORS = [
    '#39ff14','#ff073a','#ff6b35','#fff01f','#0fffff',
    '#ff10f0','#bc13fe','#08f7fe','#fe53bb','#f5d300',
    '#00ff41','#ff4500','#ff69b4','#7fff00','#00bfff',
    '#ffffff','#aaaaaa','#4ade80','#facc15','#f87171',
  ];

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

  // ─── Estado do módulo ────────────────────────────────────────────────────────
  const state = {
    map: null,
    geoLayer: null,
    labelsLayer: null,   // camada de labels talhões
    fazendaLayer: null,  // camada de labels fazendas
    tileLayer: null,
    overlayLayer: null,
    currentStyle: 'satelite',
    allFeatures: [],
    dadosMap: {},
    selectedFazenda: '',
    hiddenStages: new Set(),   // estágios ocultos (lógica invertida)
    customColors: {},          // stageKey → cor customizada
    activeVariedades: new Set(),
    currentFiltered: [],       // cache da última lista filtrada
    lastUpdate: null,
    initialized: false,
    lastZoom: null,            // para zoom-aware labels
  };

  // ─── Helpers de cor/estágio ──────────────────────────────────────────────────
  function normalizeStage(s) {
    if (!s) return '';
    return s.trim().toUpperCase()
      .replace('Âº', 'º').replace('Â°', 'º').replace('ÂºC', 'ºC')
      .replace(/\uFFFD/g, 'º');
  }

  function getStageColor(estagio) {
    if (!estagio) return COLOR_NONE;
    const key = normalizeStage(estagio);
    for (const [k, v] of Object.entries(STAGE_CONFIG)) {
      if (k.toUpperCase() === key) return v.color;
    }
    for (const [k, v] of Object.entries(STAGE_CONFIG)) {
      if (key.includes(k.toUpperCase()) || k.toUpperCase().includes(key)) return v.color;
    }
    return COLOR_NONE;
  }

  function getStageLabel(estagio) {
    if (!estagio) return 'Sem dado';
    const key = normalizeStage(estagio);
    for (const [k, v] of Object.entries(STAGE_CONFIG)) {
      if (k.toUpperCase() === key) return v.label;
    }
    return estagio;
  }

  // ─── Interior point — delegado ao LabelEngine (polylabel) ────────────────────
  // mantido para compatibilidade de chamadas legadas
  function getInteriorPoint(coords) {
    if (!coords || coords.length < 3) return null;
    try {
      const result = polylabel([coords], 0.00001);
      return [result[1], result[0]]; // [lat, lng]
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

    state.map = L.map('mapAreaGeral', {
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
    buildLegendControl().addTo(state.map);
    setupMapStyleFilter();
    setupFilters();
    setupSidebarToggle();
    setupCollapsibleFilters('sidebarAG');
    setupZoomHint('mapAreaGeral');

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

    if (state.tileLayer)   { state.map.removeLayer(state.tileLayer);   state.tileLayer = null; }
    if (state.overlayLayer){ state.map.removeLayer(state.overlayLayer); state.overlayLayer = null; }

    const pane = state.map.getPane('tilePane');
    if (pane) pane.style.filter = cfg.filter || '';

    state.tileLayer = L.tileLayer(cfg.url, { attribution: cfg.attribution, ...cfg.options }).addTo(state.map);

    if (cfg.overlay) {
      state.overlayLayer = L.tileLayer(cfg.overlay.url, {
        attribution: cfg.overlay.attribution, ...cfg.overlay.options,
      }).addTo(state.map);
    }

    document.querySelectorAll('#mapStyleFiltersAG .map-style-chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === key);
    });
  }

  function setupMapStyleFilter() {
    const container = document.getElementById('mapStyleFiltersAG');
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

  // ─── Legenda flutuante interativa ────────────────────────────────────────────
  function buildLegendControl() {
    const LegendControl = L.Control.extend({
      options: { position: 'bottomright' },
      onAdd() {
        const div = L.DomUtil.create('div', 'map-legend-overlay');
        let collapsed = false;

        const header = L.DomUtil.create('div', 'map-legend-title', div);
        header.innerHTML = `
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
            <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
          </svg>
          Estágio de Corte
          <span class="legend-toggle-icon">▾</span>
        `;

        const body = L.DomUtil.create('div', 'map-legend-items', div);
        const allItems = Object.entries(STAGE_CONFIG).sort((a, b) => a[1].order - b[1].order);
        for (const [stageKey, v] of allItems) {
          const normalKey = stageKey.toUpperCase();
          const row = L.DomUtil.create('div', 'legend-item', body);
          row.dataset.stageKey = normalKey;
          if (state.hiddenStages.has(normalKey)) row.classList.add('hidden');

          // Toggle eye button
          const toggleBtn = L.DomUtil.create('button', 'legend-toggle', row);
          toggleBtn.title = 'Mostrar/ocultar';
          toggleBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
          if (state.hiddenStages.has(normalKey)) toggleBtn.classList.add('off');

          toggleBtn.addEventListener('click', e => {
            e.stopPropagation();
            if (state.hiddenStages.has(normalKey)) {
              state.hiddenStages.delete(normalKey);
              row.classList.remove('hidden');
              toggleBtn.classList.remove('off');
            } else {
              state.hiddenStages.add(normalKey);
              row.classList.add('hidden');
              toggleBtn.classList.add('off');
            }
            updateMap();
          });

          // Color swatch — abre color picker global
          const currentColor = state.customColors[normalKey] || v.color;
          const swatch = L.DomUtil.create('span', 'legend-swatch', row);
          swatch.style.background = currentColor;
          swatch.title = 'Alterar cor';

          swatch.addEventListener('click', e => {
            e.stopPropagation();
            window.openColorPicker(swatch, state.customColors[normalKey] || v.color, newColor => {
              applyColor(normalKey, newColor, swatch);
              // Sync swatch in map legend
              const legendRow = document.querySelector(`.map-legend-items .legend-item[data-stage-key="${normalKey}"] .legend-swatch`);
              if (legendRow) legendRow.style.background = newColor;
            });
          });

          const label = L.DomUtil.create('span', 'legend-label', row);
          label.textContent = v.label;
        }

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

  function applyColor(normalKey, color, swatch) {
    state.customColors[normalKey] = color;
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
      const [geoRes, dadosRes] = await Promise.all([
        fetch('/api/geojson'),
        fetch('/api/dados'),
      ]);
      if (!geoRes.ok) throw new Error('Falha ao carregar GeoJSON');
      if (!dadosRes.ok) throw new Error('Falha ao carregar dados Excel');

      const geojson = await geoRes.json();
      const dados   = await dadosRes.json();

      state.dadosMap = {};
      for (const row of dados) state.dadosMap[row.KEY] = row;

      state.allFeatures = geojson.features || [];
      updateMap();
      updateSidebar();
      updateFilterOptions(); // garante disponibilidade correta após DOM criado pelo updateSidebar
      setStatus('ok', `${state.allFeatures.length.toLocaleString('pt-BR')} talhões carregados`);
      document.getElementById('loadingOverlayAG').classList.add('hidden');
      state.lastUpdate = new Date();
      updateTimestamp();

    } catch (err) {
      console.error('[AreaGeral] Erro ao carregar dados:', err);
      setStatus('error', 'Erro ao carregar — verifique o servidor');
      document.getElementById('loadingOverlayAG').classList.add('hidden');
    }
  }

  // ─── Renderizar polígonos ────────────────────────────────────────────────────
  function updateMap() {
    if (state.geoLayer)   { state.map.removeLayer(state.geoLayer);   state.geoLayer = null; }
    state.labelsLayer.clearLayers();
    state.fazendaLayer.clearLayers();

    const filtered = state.allFeatures.filter(feat => {
      const p = feat.properties;
      if (state.selectedFazenda && p.CODIGO !== state.selectedFazenda) return false;
      // hiddenStages: excluir features cujo estágio está na lista de ocultos
      if (state.hiddenStages.size > 0) {
        const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
        const row = state.dadosMap[key];
        const stage = normalizeStage(row ? row.ESTAGIO : (p.ESTAGIO || ''));
        if (state.hiddenStages.has(stage)) return false;
      }
      // Filtro de variedade
      if (state.activeVariedades.size > 0) {
        const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
        const row = state.dadosMap[key];
        const variedade = (row && row.VARIEDADE) ? row.VARIEDADE.trim() : '';
        if (!state.activeVariedades.has(variedade)) return false;
      }
      return true;
    });

    // Salvar cache para reutilização em zoom-aware labels
    state.currentFiltered = filtered;
    state.lastZoom = state.map.getZoom();

    // Atualizar disponibilidade dos filtros (cross-filter)
    updateFilterOptions();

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

    // Adicionar labels
    addLabels(filtered);

    if (state.selectedFazenda && filtered.length > 0) {
      try {
        const bounds = state.geoLayer.getBounds();
        if (bounds.isValid()) state.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      } catch {}
    }
  }

  function styleFeature(feature) {
    const p = feature.properties;
    const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
    const row = state.dadosMap[key];
    const estagio = row ? row.ESTAGIO : (p.ESTAGIO || '');
    const normalKey = normalizeStage(estagio);
    const color = state.customColors[normalKey] || getStageColor(estagio);
    return { fillColor: color, fillOpacity: 0.45, color: '#3a2e10', weight: 1, opacity: 0.95 };
  }

  // ─── Labels de talhões e fazendas — motor profissional (zoom-aware) ──────────
  function addLabels(features) {
    const currentZoom = state.map.getZoom();
    const showTalhaoLabels = currentZoom >= 12;

    // Agrupamentos por fazenda para o label central
    const fazendaBounds = new Map(); // CODIGO → L.latLngBounds acumulado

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
        L.marker(center, { icon, interactive: false, zIndexOffset: 5 })
          .addTo(state.labelsLayer);
      }

      // ── 4. Acumular bounds da fazenda ────────────────────────────────────────
      if (p.CODIGO) {
        const latLng = L.latLng(center[0], center[1]);
        if (fazendaBounds.has(p.CODIGO)) {
          fazendaBounds.get(p.CODIGO).bounds.extend(latLng);
          const existing = fazendaBounds.get(p.CODIGO);
          if (!existing.nome && (p.NOME_FAZENDA || p.COD_NOME)) {
            existing.nome = p.NOME_FAZENDA || p.COD_NOME;
          }
        } else {
          const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
          const row = state.dadosMap[key];
          const nome = (row && row.NOME_FAZENDA) || p.NOME_FAZENDA || p.COD_NOME || '';
          fazendaBounds.set(p.CODIGO, {
            bounds: L.latLngBounds(latLng, latLng),
            nome,
          });
        }
      }
    }

    // ── 5. Label central por fazenda (sempre visível) ────────────────────────
    for (const [codigo, info] of fazendaBounds) {
      const center = info.bounds.getCenter();
      const nome = info.nome || '';
      const icon = LabelEngine.createFazendaIcon(codigo, nome, currentZoom);
      L.marker([center.lat, center.lng], { icon, interactive: false, zIndexOffset: 20 })
        .addTo(state.fazendaLayer);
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
    const p = feature.properties;
    const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
    const row = state.dadosMap[key] || {};
    const estagio    = row.ESTAGIO    || p.ESTAGIO    || '';
    const color      = getStageColor(estagio);
    const label      = getStageLabel(estagio);
    const nomeFazenda = row.NOME_FAZENDA || p.NOME_FAZENDA || '—';
    const area       = row.AREA       || p.AREA       || '—';
    const fornecedor = row.FORNECEDOR  || p.FORNECEDOR  || '—';
    const variedade  = row.VARIEDADE   || '—';

    const html = `
      <div class="popup-inner">
        <div class="popup-title">
          <span class="popup-stage-dot" style="background:${color}"></span>
          ${nomeFazenda}
        </div>
        <div class="popup-row"><span class="popup-key">Código</span><span class="popup-val">${p.CODIGO}</span></div>
        <div class="popup-row"><span class="popup-key">Talhão</span><span class="popup-val">#${p.TALHAO}</span></div>
        <div class="popup-row">
          <span class="popup-key">Estágio</span>
          <span class="popup-val"><span class="popup-stage-badge" style="color:${color};border-color:${color}">${label || '—'}</span></span>
        </div>
        <div class="popup-row"><span class="popup-key">Área</span><span class="popup-val">${parseFloat(area || 0).toFixed(2)} ha</span></div>
        <div class="popup-row"><span class="popup-key">Fornecedor</span><span class="popup-val" style="max-width:130px;font-size:11px">${fornecedor}</span></div>
        ${variedade !== '—' ? `<div class="popup-row"><span class="popup-key">Variedade</span><span class="popup-val">${variedade}</span></div>` : ''}
      </div>
    `;
    L.popup({ maxWidth: 280 }).setLatLng(e.latlng).setContent(html).openOn(state.map);
  }

  // ─── Sidebar ─────────────────────────────────────────────────────────────────
  function updateSidebar() {
    const fazendaMap = new Map();
    for (const feat of state.allFeatures) {
      const p = feat.properties;
      if (p.CODIGO && !fazendaMap.has(p.CODIGO))
        fazendaMap.set(p.CODIGO, p.NOME_FAZENDA || p.COD_NOME || p.CODIGO);
    }
    for (const row of Object.values(state.dadosMap)) {
      if (row.CODIGO && !fazendaMap.has(row.CODIGO))
        fazendaMap.set(row.CODIGO, row.NOME_FAZENDA || row.CODIGO);
    }

    const sorted = [...fazendaMap.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    const select = document.getElementById('fazendaSelectAG');
    select.innerHTML = '<option value="">Todas as fazendas</option>';
    for (const [codigo, nome] of sorted) {
      const opt = document.createElement('option');
      opt.value = codigo;
      opt.textContent = `${codigo} — ${nome}`;
      select.appendChild(opt);
    }

    const matched = state.allFeatures.filter(f => {
      const key = f.properties.KEY || `${f.properties.CODIGO}_${f.properties.TALHAO}`;
      return !!state.dadosMap[key];
    }).length;

    let totalArea = 0;
    for (const feat of state.allFeatures) {
      const p = feat.properties;
      const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
      const row = state.dadosMap[key] || p;
      totalArea += parseFloat(row.AREA || 0);
    }

    document.getElementById('statFeaturesAG').textContent = state.allFeatures.length.toLocaleString('pt-BR');
    document.getElementById('statFazendasAG').textContent  = fazendaMap.size.toLocaleString('pt-BR');
    document.getElementById('statMatchedAG').textContent   = matched.toLocaleString('pt-BR');
    document.getElementById('statAreaAG').textContent      = Math.round(totalArea).toLocaleString('pt-BR');

    buildStageFilters();
    buildVariedadeFilters();
  }

  function buildStageFilters() {
    const stagesPresent = new Set();
    for (const feat of state.allFeatures) {
      const p = feat.properties;
      const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
      const row = state.dadosMap[key];
      const estagio = row ? row.ESTAGIO : (p.ESTAGIO || '');
      if (estagio) stagesPresent.add(normalizeStage(estagio));
    }

    const sorted = [...stagesPresent].sort((a, b) => {
      const findOrder = s => {
        for (const [k, v] of Object.entries(STAGE_CONFIG)) {
          if (k.toUpperCase() === s.toUpperCase()) return v.order;
        }
        return 99;
      };
      return findOrder(a) - findOrder(b);
    });

    const container = document.getElementById('estagioFiltersAG');
    container.innerHTML = '';
    container.style.flexDirection = 'column';
    for (const stage of sorted) {
      const color = state.customColors[stage] || getStageColor(stage);
      const label = getStageLabel(stage);
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.dataset.stageKey = stage;
      if (state.hiddenStages.has(stage)) item.classList.add('hidden');

      // Toggle eye
      const toggleBtn = document.createElement('button');
      toggleBtn.className = 'legend-toggle' + (state.hiddenStages.has(stage) ? ' off' : '');
      toggleBtn.title = 'Mostrar/ocultar';
      toggleBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      toggleBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (state.hiddenStages.has(stage)) {
          state.hiddenStages.delete(stage);
          item.classList.remove('hidden');
          toggleBtn.classList.remove('off');
        } else {
          state.hiddenStages.add(stage);
          item.classList.add('hidden');
          toggleBtn.classList.add('off');
        }
        updateMap();
      });

      // Swatch — abre color picker global (position: fixed)
      const swatch = document.createElement('span');
      swatch.className = 'legend-swatch';
      swatch.style.background = color;
      swatch.title = 'Alterar cor';
      swatch.addEventListener('click', ev => {
        ev.stopPropagation();
        window.openColorPicker(swatch, state.customColors[stage] || getStageColor(stage), newColor => {
          applyColor(stage, newColor, swatch);
        });
      });

      const lbl = document.createElement('span');
      lbl.className = 'legend-label';
      lbl.textContent = label;

      item.appendChild(toggleBtn);
      item.appendChild(swatch);
      item.appendChild(lbl);
      container.appendChild(item);
    }
  }

  // ─── Filtro de Variedade ──────────────────────────────────────────────────────
  function buildVariedadeFilters() {
    const container = document.getElementById('variedadeFiltersAG');
    if (!container) return;

    const variedadesPresent = new Set();
    for (const row of Object.values(state.dadosMap)) {
      if (row.VARIEDADE && row.VARIEDADE.trim()) {
        variedadesPresent.add(row.VARIEDADE.trim());
      }
    }

    const sorted = [...variedadesPresent].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    container.innerHTML = '';

    for (const variedade of sorted) {
      const chip = document.createElement('div');
      chip.className = 'estagio-chip' + (state.activeVariedades.has(variedade) ? ' active' : '');
      chip.dataset.variedade = variedade;
      chip.style.setProperty('--chip-color', 'var(--accent)');
      chip.textContent = variedade;
      chip.addEventListener('click', () => {
        if (state.activeVariedades.has(variedade)) {
          state.activeVariedades.delete(variedade);
          chip.classList.remove('active');
        } else {
          state.activeVariedades.add(variedade);
          chip.classList.add('active');
        }
        updateMap();
      });
      container.appendChild(chip);
    }
  }

  // ─── Cross-filter: atualiza disponibilidade de cada filtro ─────────────────
  function updateFilterOptions() {
    const stagesAvail    = new Set();
    const variedadesAvail = new Set();
    const fazendasAvail  = new Set();

    for (const feat of state.allFeatures) {
      const p   = feat.properties;
      const key = p.KEY || `${p.CODIGO}_${p.TALHAO}`;
      const row = state.dadosMap[key] || {};
      const stage     = normalizeStage(row.ESTAGIO || p.ESTAGIO || '');
      const variedade = (row.VARIEDADE || '').trim();
      const codigo    = p.CODIGO;

      const passFazenda   = !state.selectedFazenda || codigo === state.selectedFazenda;
      const passStage     = state.hiddenStages.size === 0 || !state.hiddenStages.has(stage);
      const passVariedade = state.activeVariedades.size === 0 || state.activeVariedades.has(variedade);

      // Estágios disponíveis: features que passam no filtro fazenda + variedade
      if (passFazenda && passVariedade && stage) stagesAvail.add(stage);

      // Variedades disponíveis: features que passam no filtro fazenda + estágio
      if (passFazenda && passStage && variedade) variedadesAvail.add(variedade);

      // Fazendas disponíveis: features que passam no filtro estágio + variedade
      if (passStage && passVariedade && codigo) fazendasAvail.add(codigo);
    }

    // Mostrar/ocultar itens de estágio (sidebar + legenda flutuante do mapa)
    document.querySelectorAll('.legend-item[data-stage-key]').forEach(item => {
      item.classList.toggle('filter-unavailable', !stagesAvail.has(item.dataset.stageKey));
    });

    // Mostrar/ocultar chips de variedade
    document.querySelectorAll('#variedadeFiltersAG .estagio-chip[data-variedade]').forEach(chip => {
      chip.classList.toggle('filter-unavailable', !variedadesAvail.has(chip.dataset.variedade));
    });

    // Mostrar/ocultar opções do select de fazenda
    const select = document.getElementById('fazendaSelectAG');
    if (select) {
      select.querySelectorAll('option').forEach(opt => {
        if (!opt.value) { opt.hidden = false; return; }
        opt.hidden = !fazendasAvail.has(opt.value);
      });
    }
  }

  function setupFilters() {
    const select = document.getElementById('fazendaSelectAG');
    const search = document.getElementById('searchInputAG');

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
    const sidebar   = document.getElementById('sidebarAG');
    const toggleBtn = document.getElementById('sidebarToggleAG');
    const openBtn   = document.getElementById('sidebarOpenBtnAG');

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
    const dot  = document.getElementById('statusDotAG');
    const text = document.getElementById('statusTextAG');
    if (dot)  dot.className = `status-dot ${type}`;
    if (text) text.textContent = msg;
  }

  function updateTimestamp() {
    if (!state.lastUpdate) return;
    const el = document.getElementById('updateTextAG');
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
    // Mostrar hint inicial após carregar dados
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
