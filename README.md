# 🌾 Talhões Agrícolas — Sistema de Mapeamento Interativo

Sistema web completo para visualização de talhões agrícolas com mapa interativo Leaflet,
atualização automática ao trocar arquivos e dashboard moderno.

---

## 📁 Estrutura do Projeto

```
talhoes-agricolas/
├── server.js              ← Backend Node.js (sem dependências externas)
├── package.json
├── data/                  ← 📂 PASTA MONITORADA — coloque seus arquivos aqui
│   ├── dados.xlsx         ← Planilha Excel com os dados dos talhões
│   ├── mapa.shp           ← Shapefile (geometrias)
│   ├── mapa.shx           ← Índice do shapefile
│   ├── mapa.dbf           ← Atributos do shapefile
│   ├── mapa.prj           ← Projeção (UTM Zone 22S esperado)
│   ├── mapa.geojson       ← Gerado automaticamente pelo sistema
│   └── dados.json         ← Gerado automaticamente pelo sistema
├── public/
│   ├── index.html         ← Interface do mapa
│   ├── style.css          ← Estilos dashboard
│   └── app.js             ← Lógica do mapa (Leaflet)
└── scripts/
    └── shp2geojson.py     ← Conversor Shapefile → GeoJSON (Python puro)
```

---

## 🚀 Como Instalar e Rodar

### Pré-requisitos

- **Node.js** v16+ → https://nodejs.org
- **Python 3** com `pandas` e `openpyxl`:
  ```bash
  pip install pandas openpyxl
  ```

### 1. Iniciar o servidor

```bash
# Entre na pasta do projeto
cd talhoes-agricolas

# Rode o servidor (sem npm install necessário — zero dependências externas)
node server.js
```

### 2. Acessar o mapa

Abra no navegador: **http://localhost:3000**

---

## 📂 Como Usar a Pasta /data

### Estrutura esperada do Excel (`dados.xlsx`)

| Coluna | Campo |
|--------|-------|
| A | SAFRA |
| B | INSTANCIA |
| C | **CODIGO** ← chave de relacionamento |
| D | NOME_FAZENDA |
| E | **TALHAO** ← chave de relacionamento |
| F | AREA |
| G | **ESTAGIO** ← define a cor no mapa |
| H | FORNECEDOR |
| I | VARIEDADE |

### Estrutura esperada do Shapefile

O shapefile deve ter os campos:
- `CODIGO` — código da fazenda
- `TALHAO` — número do talhão
- `ESTAGIO` — estágio do corte
- `AREA`, `FORNECEDOR`, `NOME_FAZEN` (ou `NOME_FAZENDA`)

**Projeção suportada:** UTM Zone 22S (WGS84) — conversão para WGS84 lat/lon feita automaticamente.

---

## 🔄 Como Atualizar os Arquivos

### Para atualizar os dados:

1. **Substitua** o arquivo `data/dados.xlsx` com a nova versão
2. O sistema detecta a mudança automaticamente (em ~1,5 segundo)
3. Reconverte para JSON
4. O mapa atualiza no navegador via SSE (sem recarregar a página)

### Para atualizar o shapefile:

1. **Substitua** os arquivos `data/mapa.shp`, `mapa.dbf`, `mapa.shx`
2. O sistema reconverte automaticamente para GeoJSON
3. O mapa atualiza via SSE

### Conversão manual (se necessário):

```bash
# Excel → JSON
python3 -c "
import pandas as pd, json
df = pd.read_excel('data/dados.xlsx', header=0, dtype=str)
df['KEY'] = df['CODIGO'].str.strip() + '_' + df['TALHAO'].str.strip()
df.fillna('').to_json('data/dados.json', orient='records', force_ascii=False)
"

# Shapefile → GeoJSON
python3 scripts/shp2geojson.py data/mapa.shp data/mapa.dbf data/mapa.shx data/mapa.geojson
```

---

## 🌈 Regra de Cores por Estágio

| Estágio | Cor |
|---------|-----|
| Plantio Ano e Meio | 🟢 Verde claro |
| 1º Corte | 🟢 Verde |
| 2º Corte | 🟡 Verde-amarelo |
| 3º Corte | 🟡 Amarelo |
| 4º Corte | 🟠 Laranja |
| 5º Corte | 🔴 Vermelho claro |
| 6º Corte | 🔴 Vermelho |
| 7º Corte | 🔴 Vermelho escuro |
| 8º Corte / Acima | 🟤 Vermelho muito escuro |
| Reforma | ⚫ Cinza azulado |
| Expansão | 🟣 Roxo |
| Sem dado | ⬛ Cinza escuro |

---

## 🔗 API Endpoints

| Endpoint | Descrição |
|----------|-----------|
| `GET /api/geojson` | GeoJSON dos talhões |
| `GET /api/dados` | Dados do Excel em JSON |
| `GET /api/status` | Status do servidor e contagens |
| `GET /api/events` | SSE para atualizações em tempo real |

---

## ⚙️ Funcionalidades

- ✅ Mapa interativo com OpenStreetMap
- ✅ Polígonos coloridos por estágio de corte
- ✅ Popup com código, talhão, estágio, área, fornecedor e variedade
- ✅ Filtro por fazenda com busca de texto
- ✅ Filtro por estágio (chips clicáveis)
- ✅ Zoom automático ao selecionar fazenda
- ✅ Hover com destaque nos polígonos
- ✅ Legenda fixa na sidebar
- ✅ Watcher automático de arquivos
- ✅ Reconversão automática (Excel→JSON, SHP→GeoJSON)
- ✅ Atualização em tempo real via SSE (sem reload)
- ✅ Zero dependências npm externas
- ✅ Python puro para conversão (sem GDAL/fiona necessário)

---

## 🛠️ Solução de Problemas

**Mapa não carrega:**
- Verifique se `node server.js` está rodando
- Acesse http://localhost:3000/api/status para diagnóstico

**Dados não aparecem:**
- Confirme que `data/dados.xlsx` e os arquivos `.shp/.dbf/.shx` existem
- Verifique o console do servidor por erros de conversão

**Estágios com cor errada:**
- O campo `ESTAGIO` no Excel deve conter texto como "2º CORTE", "REFORMA" etc.
- Verifique a encoding do arquivo (UTF-8 recomendado)

**Projeção diferente de UTM 22S:**
- Edite a função `utm_to_latlon` em `scripts/shp2geojson.py`
- Altere `zone_number=22` para o fuso correto
