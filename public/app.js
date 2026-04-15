/**
 * app.js — Controlador principal
 * Gerencia troca de abas (SPA) e SSE para atualizações em tempo real
 */

// ─── Controle de abas ─────────────────────────────────────────────────────────
const tabsLoaded = { 'area-geral': false, 'ordem-corte': false };

function switchTab(tabKey) {
  // Atualizar nav tabs
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabKey);
  });

  // Mostrar/ocultar painéis
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `tab-${tabKey}`);
  });

  // Inicializar módulo na primeira abertura
  if (tabKey === 'area-geral') {
    requestAnimationFrame(() => MapaAreaGeral.invalidateSize());
  } else if (tabKey === 'ordem-corte') {
    if (!tabsLoaded['ordem-corte']) {
      tabsLoaded['ordem-corte'] = true;
      // Aguarda o browser renderizar o container antes de inicializar o Leaflet
      requestAnimationFrame(() => {
        MapaOrdemCorte.init();
        MapaOrdemCorte.loadData();
      });
    } else {
      requestAnimationFrame(() => MapaOrdemCorte.invalidateSize());
    }
  }
}

function setupTabs() {
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
}

// ─── Status global (header) ───────────────────────────────────────────────────
function setGlobalStatus(type, msg) {
  const dot  = document.getElementById('globalStatusDot');
  const text = document.getElementById('globalStatusText');
  if (dot)  dot.className = `status-dot ${type}`;
  if (text) text.textContent = msg;
}

// ─── SSE — atualizações em tempo real ────────────────────────────────────────
function setupSSE() {
  const source = new EventSource('/api/events');

  source.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'update') {
        console.log('[SSE] Dados atualizados no servidor, recarregando...');

        const badgeAG = document.getElementById('updateBadgeAG');
        const badgeOC = document.getElementById('updateBadgeOC');

        MapaAreaGeral.loadData().then(() => {
          if (badgeAG) {
            badgeAG.classList.add('visible');
            setTimeout(() => badgeAG.classList.remove('visible'), 3000);
          }
        });

        if (tabsLoaded['ordem-corte']) {
          MapaOrdemCorte.loadData().then(() => {
            if (badgeOC) {
              badgeOC.classList.add('visible');
              setTimeout(() => badgeOC.classList.remove('visible'), 3000);
            }
          });
        }

        setGlobalStatus('ok', 'Dados atualizados');
      }
    } catch {}
  };

  source.onopen = () => setGlobalStatus('ok', 'Conectado');
  source.onerror = () => {
    setGlobalStatus('error', 'Reconectando...');
    setTimeout(() => setupSSE(), 5000);
  };
}

// ─── Global Color Picker ──────────────────────────────────────────────────────
window.openColorPicker = (function () {
  let _cb = null;
  const picker = document.getElementById('globalColorPicker');
  const input  = document.getElementById('globalColorInput');
  const grid   = document.getElementById('globalColorGrid');

  // Generate 10 rows × 30 hues = 300 colors
  (function buildGrid() {
    const rows = [
      [100, 55], // neon vivid
      [90,  50], // bright
      [80,  45], // medium-vivid
      [70,  38], // deep
      [65,  28], // dark
      [80,  62], // light vivid
      [65,  70], // pastel
      [45,  78], // soft
      [35,  55], // muted
    ];
    const N = 30;
    const fragment = document.createDocumentFragment();
    rows.forEach(([s, l]) => {
      for (let i = 0; i < N; i++) {
        const h = Math.round(i * 360 / N);
        const sw = document.createElement('span');
        sw.className = 'cp-swatch';
        sw.style.background = `hsl(${h},${s}%,${l}%)`;
        sw.addEventListener('click', ev => {
          ev.stopPropagation();
          if (_cb) _cb(sw.style.background);
          picker.classList.remove('visible');
        });
        fragment.appendChild(sw);
      }
    });
    // Grays row (30 steps: black → white)
    for (let i = 0; i < N; i++) {
      const l = Math.round(i * 95 / (N - 1));
      const sw = document.createElement('span');
      sw.className = 'cp-swatch';
      sw.style.background = `hsl(0,0%,${l}%)`;
      sw.addEventListener('click', ev => {
        ev.stopPropagation();
        if (_cb) _cb(sw.style.background);
        picker.classList.remove('visible');
      });
      fragment.appendChild(sw);
    }
    grid.appendChild(fragment);
  })();

  input.addEventListener('input', () => { if (_cb) _cb(input.value); });
  picker.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => picker.classList.remove('visible'));

  return function openColorPicker(anchorEl, currentColor, callback) {
    _cb = callback;
    // HSL colors can't go into <input type=color>, use a fallback
    input.value = (currentColor && currentColor.startsWith('#')) ? currentColor : '#4ade80';

    // Position picker below anchor, adjusting if off-screen
    picker.classList.add('visible');
    const ar = anchorEl.getBoundingClientRect();
    let top  = ar.bottom + 6;
    let left = ar.left;
    const pw = picker.offsetWidth  || 540;
    const ph = picker.offsetHeight || 200;
    if (left + pw > window.innerWidth  - 8) left = window.innerWidth  - pw - 8;
    if (top  + ph > window.innerHeight - 8) top  = ar.top - ph - 6;
    if (left < 8) left = 8;
    if (top  < 8) top  = 8;
    picker.style.left = left + 'px';
    picker.style.top  = top  + 'px';
  };
})();

// ─── Boot ─────────────────────────────────────────────────────────────────────
(function boot() {
  // Registrar Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Detectar modo offline
  function updateOnlineStatus() {
    const offline = !navigator.onLine;
    document.getElementById('offlineBanner').classList.toggle('visible', offline);
    document.getElementById('globalStatusText').textContent = offline ? 'Modo offline' : 'Conectado';
  }
  window.addEventListener('online',  updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();

  setupTabs();

  // Inicializar aba padrão (Area Geral)
  MapaAreaGeral.init();
  tabsLoaded['area-geral'] = true;

  setGlobalStatus('loading', 'Carregando...');

  MapaAreaGeral.loadData().then(() => {
    setGlobalStatus('ok', 'Dados carregados');
  }).catch(() => {
    setGlobalStatus('error', 'Erro ao carregar');
  });

  setupSSE();
})();
