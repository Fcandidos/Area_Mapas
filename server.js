/**
 * 🌾 Talhões Agrícolas - Servidor Backend
 * Serve dados geoespaciais e Excel via API REST
 * com watcher automático de arquivos e reconversão
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// ─── Configurações ────────────────────────────────────────────────────────────
const PORT = 3000;
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

const PATHS = {
  xlsx: path.join(DATA_DIR, 'dados.xlsx'),
  shp:  path.join(DATA_DIR, 'mapa.shp'),
  dbf:  path.join(DATA_DIR, 'mapa.dbf'),
  shx:  path.join(DATA_DIR, 'mapa.shx'),
  geojson: path.join(DATA_DIR, 'mapa.geojson'),
  dadosJson:  path.join(DATA_DIR, 'dados.json'),
  dados2Json: path.join(DATA_DIR, 'dados2.json'),
};

// ─── Estado em memória ────────────────────────────────────────────────────────
let cachedGeoJSON = null;
let cachedDados   = null;
let cachedDados2  = null;
let lastUpdate    = null;
let clients       = []; // SSE clients para live update

// ─── Utilitários ──────────────────────────────────────────────────────────────
function log(msg) {
  const ts = new Date().toLocaleTimeString('pt-BR');
  console.log(`[${ts}] ${msg}`);
}

function mimeType(ext) {
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.ico':  'image/x-icon',
  };
  return map[ext] || 'text/plain';
}

// ─── Conversão Excel → JSON (Python inline) ───────────────────────────────────
function convertExcel() {
  if (!fs.existsSync(PATHS.xlsx)) {
    log('⚠️  dados.xlsx não encontrado, pulando conversão Excel.');
    return false;
  }
  log('📊 Convertendo Excel → JSON...');
  const script = `
import pandas as pd, json, sys
try:
    df = pd.read_excel('${PATHS.xlsx}', header=0, dtype=str)
    df['KEY'] = df['CODIGO'].str.strip() + '_' + df['TALHAO'].str.strip()
    cols = ['KEY','CODIGO','NOME_FAZENDA','TALHAO','AREA','ESTAGIO','FORNECEDOR','VARIEDADE']
    available = [c for c in cols if c in df.columns]
    data = df[available].fillna('').to_dict(orient='records')
    with open('${PATHS.dadosJson}', 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    print(f'OK:{len(data)}')
except Exception as e:
    print(f'ERRO:{e}', file=sys.stderr)
    sys.exit(1)
`;
  try {
    const result = execSync(`python3 -c "${script.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`, {
      encoding: 'utf-8', timeout: 30000
    });
    log(`✅ Excel convertido: ${result.trim()} registros`);
    return true;
  } catch (e) {
    log(`❌ Erro ao converter Excel: ${e.message}`);
    return false;
  }
}

// ─── Conversão Excel Planilha2 → JSON ────────────────────────────────────────
function convertExcelPlanilha2() {
  if (!fs.existsSync(PATHS.xlsx)) {
    log('⚠️  dados.xlsx não encontrado, pulando conversão Planilha2.');
    return false;
  }
  log('📊 Convertendo Planilha2 → JSON...');
  const outPath  = PATHS.dados2Json.replace(/\\/g, '/');
  const xlsxPath = PATHS.xlsx.replace(/\\/g, '/');
  const script = `
import pandas as pd, json, sys
try:
    df = pd.read_excel('${xlsxPath}', sheet_name='Planilha2', header=0, dtype=str)
    rename = {}
    for c in df.columns:
        norm = c.encode('ascii','ignore').decode().strip()
        if 'DIG' in norm.upper() or norm.upper() == 'CODIGO': rename[c] = 'CODIGO'
        elif norm.upper() in ('FAZENDA', 'NOME_FAZENDA'): rename[c] = 'NOME_FAZENDA'
        else: rename[c] = norm
    df = df.rename(columns=rename)
    if 'OC' in df.columns:
        df = df[df['OC'].str.strip().str.upper().fillna('') != 'TOTAL']
    df['KEY'] = df['CODIGO'].str.strip() + '_' + df['TALHAO'].str.strip()
    cols = ['KEY','UNIDADE','CODIGO','NOME_FAZENDA','TALHAO','ESTAGIO','OC','AREA','TON_EST']
    available = [c for c in cols if c in df.columns]
    data = df[available].fillna('').to_dict(orient='records')
    with open('${outPath}', 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    print(f'OK:{len(data)}')
except Exception as e:
    print(f'ERRO:{e}', file=sys.stderr)
    sys.exit(1)
`;
  try {
    const result = execSync(`python3 -c "${script.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`, {
      encoding: 'utf-8', timeout: 30000
    });
    log(`✅ Planilha2 convertida: ${result.trim()} registros`);
    return true;
  } catch (e) {
    log(`❌ Erro ao converter Planilha2: ${e.message}`);
    return false;
  }
}

// ─── Conversão Shapefile → GeoJSON (Python inline) ───────────────────────────
function convertShapefile() {
  if (!fs.existsSync(PATHS.shp) || !fs.existsSync(PATHS.dbf)) {
    log('⚠️  Shapefile não encontrado, pulando conversão.');
    return false;
  }
  log('🗺️  Convertendo Shapefile → GeoJSON...');
  const pyScript = path.join(__dirname, 'scripts', 'shp2geojson.py');
  if (!fs.existsSync(pyScript)) {
    log('❌ Script shp2geojson.py não encontrado.');
    return false;
  }
  try {
    const result = execSync(
      `python3 "${pyScript}" "${PATHS.shp}" "${PATHS.dbf}" "${PATHS.shx}" "${PATHS.geojson}"`,
      { encoding: 'utf-8', timeout: 120000 }
    );
    log(`✅ GeoJSON gerado: ${result.trim()}`);
    return true;
  } catch (e) {
    log(`❌ Erro ao converter Shapefile: ${e.message}`);
    return false;
  }
}

// ─── Carregar dados em memória ────────────────────────────────────────────────
function loadData() {
  try {
    if (fs.existsSync(PATHS.geojson)) {
      const raw = fs.readFileSync(PATHS.geojson, 'utf-8');
      cachedGeoJSON = JSON.parse(raw);
      log(`📦 GeoJSON carregado: ${cachedGeoJSON.features?.length || 0} features`);
    }
    if (fs.existsSync(PATHS.dadosJson)) {
      const raw = fs.readFileSync(PATHS.dadosJson, 'utf-8');
      cachedDados = JSON.parse(raw);
      log(`📦 Dados Excel carregados: ${cachedDados.length} registros`);
    }
    if (fs.existsSync(PATHS.dados2Json)) {
      const raw = fs.readFileSync(PATHS.dados2Json, 'utf-8');
      cachedDados2 = JSON.parse(raw);
      log(`📦 Dados Planilha2 carregados: ${cachedDados2.length} registros`);
    }
    lastUpdate = new Date().toISOString();
  } catch (e) {
    log(`❌ Erro ao carregar dados: ${e.message}`);
  }
}

// ─── Notificar clientes SSE ───────────────────────────────────────────────────
function notifyClients() {
  const msg = `data: ${JSON.stringify({ type: 'update', ts: lastUpdate })}\n\n`;
  clients = clients.filter(res => {
    try { res.write(msg); return true; }
    catch { return false; }
  });
  log(`📡 ${clients.length} cliente(s) notificado(s) via SSE`);
}

// ─── Watcher de arquivos ──────────────────────────────────────────────────────
const watchDebounce = {};

function watchFile(filepath, type) {
  if (!fs.existsSync(filepath)) return;
  fs.watch(filepath, (event) => {
    if (event !== 'change' && event !== 'rename') return;
    clearTimeout(watchDebounce[filepath]);
    watchDebounce[filepath] = setTimeout(() => {
      log(`🔄 Mudança detectada: ${path.basename(filepath)} (${type})`);
      if (type === 'excel') {
        convertExcel();
        convertExcelPlanilha2();
        loadData();
      } else if (type === 'shapefile') {
        convertShapefile();
        loadData();
      }
      notifyClients();
    }, 1500);
  });
  log(`👁️  Monitorando: ${path.basename(filepath)}`);
}

// ─── Servidor HTTP ────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  // ── API: GeoJSON ──
  if (pathname === '/api/geojson') {
    if (!cachedGeoJSON) {
      res.writeHead(503); res.end('{"error":"GeoJSON não disponível"}'); return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(cachedGeoJSON));
    return;
  }

  // ── API: Dados Excel ──
  if (pathname === '/api/dados') {
    if (!cachedDados) {
      res.writeHead(503); res.end('{"error":"Dados não disponíveis"}'); return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(cachedDados));
    return;
  }

  // ── API: Dados Planilha2 ──
  if (pathname === '/api/dados2') {
    if (!cachedDados2) {
      res.writeHead(503); res.end('{"error":"Dados Planilha2 não disponíveis"}'); return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(cachedDados2));
    return;
  }

  // ── API: Status ──
  if (pathname === '/api/status') {
    const status = {
      ok: !!(cachedGeoJSON && cachedDados),
      features: cachedGeoJSON?.features?.length || 0,
      registros: cachedDados?.length || 0,
      lastUpdate,
      files: {
        xlsx: fs.existsSync(PATHS.xlsx),
        shp: fs.existsSync(PATHS.shp),
        geojson: fs.existsSync(PATHS.geojson),
        dadosJson: fs.existsSync(PATHS.dadosJson),
      }
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status));
    return;
  }

  // ── API: SSE - atualizações em tempo real ──
  if (pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ type: 'connected', ts: lastUpdate })}\n\n`);
    clients.push(res);
    req.on('close', () => {
      clients = clients.filter(c => c !== res);
    });
    return;
  }

  // ── Arquivos estáticos ──
  let filePath;
  if (pathname === '/' || pathname === '/index.html') {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  } else {
    filePath = path.join(PUBLIC_DIR, pathname);
  }

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end(`<h1>404 - Não encontrado</h1><p>${pathname}</p>`);
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mimeType(ext) });
    res.end(data);
  });
});

// ─── Inicialização ────────────────────────────────────────────────────────────
async function init() {
  log('🌾 Iniciando Sistema de Talhões Agrícolas...');

  // Converter se JSON ainda não existe
  if (!fs.existsSync(PATHS.geojson))    convertShapefile();
  if (!fs.existsSync(PATHS.dadosJson))  convertExcel();
  if (!fs.existsSync(PATHS.dados2Json)) convertExcelPlanilha2();

  // Carregar dados em memória
  loadData();

  // Watchers
  watchFile(PATHS.xlsx, 'excel');
  watchFile(PATHS.shp, 'shapefile');
  watchFile(PATHS.dbf, 'shapefile');

  // Iniciar servidor
  server.listen(PORT, () => {
    log(`\n🚀 Servidor rodando em http://localhost:${PORT}`);
    log(`📁 Pasta monitorada: ${DATA_DIR}`);
    log(`📡 Eventos SSE: http://localhost:${PORT}/api/events`);
    log(`📊 API Status:  http://localhost:${PORT}/api/status\n`);
  });
}

init();
