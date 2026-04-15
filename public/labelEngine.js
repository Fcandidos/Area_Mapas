/**
 * labelEngine.js — Motor de Labels Profissional para Talhões
 *
 * Implementa:
 * 1. Polylabel (pole of inaccessibility) — ponto ideal dentro do polígono
 * 2. Escala dinâmica de fonte baseada em zoom + área do talhão
 * 3. Canvas overlay para renderização de alta performance
 * 4. Ocultação automática de labels em polígonos pequenos
 * 5. Debounce no zoom para evitar re-renders pesados
 * 6. Texto com outline + sombra para legibilidade máxima
 */

// ─── Polylabel: Pole of Inaccessibility ──────────────────────────────────────
// Adaptado do algoritmo de Mapbox polylabel (ISC License)
// https://github.com/mapbox/polylabel
(function (global) {
  'use strict';

  function polylabel(polygon, precision, debug) {
    precision = precision || 1.0;

    // find the bounding box of the outer ring
    var minX, minY, maxX, maxY;
    for (var i = 0; i < polygon[0].length; i++) {
      var p = polygon[0][i];
      if (!i || p[0] < minX) minX = p[0];
      if (!i || p[1] < minY) minY = p[1];
      if (!i || p[0] > maxX) maxX = p[0];
      if (!i || p[1] > maxY) maxY = p[1];
    }

    var width = maxX - minX;
    var height = maxY - minY;
    var cellSize = Math.min(width, height);
    var h = cellSize / 2;

    if (cellSize === 0) {
      var degeneratePoint = [minX, minY];
      degeneratePoint.distance = 0;
      return degeneratePoint;
    }

    // a priority queue of cells in order of their "potential" (max distance to polygon)
    var cellQueue = new TinyQueue([], compareMax);

    // cover polygon with initial cells
    for (var x = minX; x < maxX; x += cellSize) {
      for (var y = minY; y < maxY; y += cellSize) {
        cellQueue.push(new Cell(x + h, y + h, h, polygon));
      }
    }

    // take centroid as the first best guess
    var bestCell = getCentroidCell(polygon);

    // also try the bounding box centroid for better results in degenerate cases
    var bboxCell = new Cell(minX + width / 2, minY + height / 2, 0, polygon);
    if (bboxCell.d > bestCell.d) bestCell = bboxCell;

    var numProbes = cellQueue.length;

    while (cellQueue.length) {
      // pick the most promising cell from the queue
      var cell = cellQueue.pop();

      // update the best cell if we found a better one
      if (cell.d > bestCell.d) {
        bestCell = cell;
        if (debug) console.log('found best %d after %d probes', Math.round(1e4 * cell.d) / 1e4, numProbes);
      }

      // do not drill down further if there's no chance of a better solution
      if (cell.max - bestCell.d <= precision) continue;

      // split the cell into four cells
      h = cell.h / 2;
      cellQueue.push(new Cell(cell.x - h, cell.y - h, h, polygon));
      cellQueue.push(new Cell(cell.x + h, cell.y - h, h, polygon));
      cellQueue.push(new Cell(cell.x - h, cell.y + h, h, polygon));
      cellQueue.push(new Cell(cell.x + h, cell.y + h, h, polygon));
      numProbes += 4;
    }

    var result = [bestCell.x, bestCell.y];
    result.distance = bestCell.d;
    return result;
  }

  function compareMax(a, b) {
    return b.max - a.max;
  }

  function Cell(x, y, h, polygon) {
    this.x = x;
    this.y = y;
    this.h = h;
    this.d = pointToPolygonDist(x, y, polygon);
    this.max = this.d + this.h * Math.SQRT2;
  }

  // signed distance from point to polygon outline (negative if point is outside)
  function pointToPolygonDist(x, y, polygon) {
    var inside = false;
    var minDistSq = Infinity;

    for (var k = 0; k < polygon.length; k++) {
      var ring = polygon[k];

      for (var i = 0, len = ring.length, j = len - 1; i < len; j = i++) {
        var a = ring[i];
        var b = ring[j];

        if ((a[1] > y !== b[1] > y) &&
          (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) inside = !inside;

        minDistSq = Math.min(minDistSq, getSegDistSq(x, y, a, b));
      }
    }

    return (inside ? 1 : -1) * Math.sqrt(minDistSq);
  }

  // get squared distance from a point to a segment
  function getSegDistSq(px, py, a, b) {
    var x = a[0];
    var y = a[1];
    var dx = b[0] - x;
    var dy = b[1] - y;

    if (dx !== 0 || dy !== 0) {
      var t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);

      if (t > 1) {
        x = b[0];
        y = b[1];
      } else if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }

    dx = px - x;
    dy = py - y;

    return dx * dx + dy * dy;
  }

  function getCentroidCell(polygon) {
    var area = 0;
    var x = 0;
    var y = 0;
    var points = polygon[0];

    for (var i = 0, len = points.length, j = len - 1; i < len; j = i++) {
      var a = points[i];
      var b = points[j];
      var f = a[0] * b[1] - b[0] * a[1];
      x += (a[0] + b[0]) * f;
      y += (a[1] + b[1]) * f;
      area += f * 3;
    }
    if (area === 0) return new Cell(points[0][0], points[0][1], 0, polygon);
    return new Cell(x / area, y / area, 0, polygon);
  }

  // Tiny Priority Queue (min-heap)
  function TinyQueue(data, compare) {
    this.data = data || [];
    this.length = this.data.length;
    this.compare = compare || function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };
    if (this.length > 0) {
      for (var i = (this.length >> 1) - 1; i >= 0; i--) this._down(i);
    }
  }

  TinyQueue.prototype = {
    push: function (item) {
      this.data.push(item);
      this.length++;
      this._up(this.length - 1);
    },
    pop: function () {
      var top = this.data[0];
      var bottom = this.data.pop();
      this.length--;
      if (this.length > 0) {
        this.data[0] = bottom;
        this._down(0);
      }
      return top;
    },
    peek: function () {
      return this.data[0];
    },
    _up: function (pos) {
      var data = this.data;
      var compare = this.compare;
      var item = data[pos];
      while (pos > 0) {
        var parent = (pos - 1) >> 1;
        var current = data[parent];
        if (compare(item, current) >= 0) break;
        data[pos] = current;
        pos = parent;
      }
      data[pos] = item;
    },
    _down: function (pos) {
      var data = this.data;
      var compare = this.compare;
      var halfLength = this.length >> 1;
      var item = data[pos];
      while (pos < halfLength) {
        var left = (pos << 1) + 1;
        var best = data[left];
        var right = left + 1;
        if (right < this.length && compare(data[right], best) < 0) {
          left = right;
          best = data[right];
        }
        if (compare(best, item) >= 0) break;
        data[pos] = best;
        pos = left;
      }
      data[pos] = item;
    }
  };

  global.polylabel = polylabel;

})(typeof window !== 'undefined' ? window : global);


// ─── LabelEngine: Motor Principal ─────────────────────────────────────────────
window.LabelEngine = (function () {
  'use strict';

  // Cache de pontos interiores calculados por feature key
  const _poleCache = new Map();

  /**
   * Calcula o pole of inaccessibility para um polígono GeoJSON
   * Retorna [lat, lng] — ordem Leaflet
   */
  function getPoleOfInaccessibility(feature) {
    const p = feature.properties;
    const cacheKey = p.KEY || `${p.CODIGO}_${p.TALHAO}`;

    if (_poleCache.has(cacheKey)) return _poleCache.get(cacheKey);

    const geom = feature.geometry;
    if (!geom) return null;

    let rings;
    if (geom.type === 'Polygon') {
      rings = geom.coordinates; // [[ring_ext], [ring_hole], ...]
    } else if (geom.type === 'MultiPolygon') {
      // Usar o maior anel externo
      let maxArea = -Infinity;
      let bestRings = null;
      for (const poly of geom.coordinates) {
        const area = _shoelaceArea(poly[0]);
        if (area > maxArea) { maxArea = area; bestRings = poly; }
      }
      rings = bestRings || geom.coordinates[0];
    } else {
      return null;
    }

    if (!rings || !rings[0] || rings[0].length < 3) return null;

    try {
      // polylabel espera precisão em unidades de coordenada
      const result = polylabel(rings, 0.00001);
      // GeoJSON é [lng, lat]; Leaflet usa [lat, lng]
      const latLng = [result[1], result[0]];
      _poleCache.set(cacheKey, latLng);
      return latLng;
    } catch (e) {
      // Fallback: centróide simples
      const ring = rings[0];
      let lat = 0, lng = 0;
      for (const [x, y] of ring) { lng += x; lat += y; }
      const n = ring.length;
      const fallback = [lat / n, lng / n];
      _poleCache.set(cacheKey, fallback);
      return fallback;
    }
  }

  /**
   * Área aproximada pelo método de Shoelace (para comparar MultiPolygon)
   */
  function _shoelaceArea(ring) {
    let area = 0;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % n];
      area += x1 * y2 - x2 * y1;
    }
    return Math.abs(area / 2);
  }

  /**
   * Calcula área em graus² do bounding box de um feature
   * Usado para decidir se o label deve ser exibido
   */
  function getFeatureBBoxArea(feature) {
    const geom = feature.geometry;
    if (!geom) return 0;

    const rings = geom.type === 'Polygon' ? [geom.coordinates[0]] :
      geom.type === 'MultiPolygon' ? geom.coordinates.map(p => p[0]) : [];

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const ring of rings) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (!isFinite(minX)) return 0;
    return (maxX - minX) * (maxY - minY);
  }

  /**
   * Escala de fonte baseada no zoom e área do polígono
   *
   * zoom:  10    11    12    13    14    15    16    17
   * base: 7px   8px   9px  10px  12px  14px  16px  18px
   *
   * Limites: min=7px, max=20px
   * Polígonos menores recebem fonte um pouco menor
   */
  function getFontSize(zoom, featureAreaDeg2) {
    // Escala base por zoom
    const BASE_SIZES = {
      10: 7,
      11: 8,
      12: 9,
      13: 10,
      14: 12,
      15: 14,
      16: 16,
      17: 18,
      18: 20,
    };
    const base = BASE_SIZES[Math.round(zoom)] || (zoom < 10 ? 6 : 20);

    // Reduzir ligeiramente para polígonos muito pequenos
    let sizeMod = 1.0;
    if (featureAreaDeg2 < 0.000001) sizeMod = 0.75;
    else if (featureAreaDeg2 < 0.00001) sizeMod = 0.85;
    else if (featureAreaDeg2 < 0.0001) sizeMod = 0.95;

    const size = Math.round(base * sizeMod);
    return Math.max(7, Math.min(20, size));
  }

  /**
   * Threshold de área mínima para exibir label (em graus²)
   * Abaixo disso, o polígono é pequeno demais para ter label legível
   */
  function shouldShowLabel(zoom, featureAreaDeg2) {
    // Mapeamento zoom → área mínima em graus²
    // (calibrado empiricamente para cana-de-açúcar típica ~5-50ha)
    const THRESHOLDS = {
      10: 0.001,
      11: 0.0005,
      12: 0.00005,
      13: 0.00001,
      14: 0.000005,
      15: 0.000001,
      16: 0,
      17: 0,
      18: 0,
    };
    const threshold = THRESHOLDS[Math.round(zoom)] ?? 0;
    return featureAreaDeg2 >= threshold;
  }

  /**
   * Cria um L.DivIcon para o label do talhão com tamanho dinâmico
   */
  function createTalhaoIcon(number, fontSize) {
    const w = Math.max(32, fontSize * (String(number).length * 0.75 + 0.5));
    const h = fontSize + 6;

    return L.divIcon({
      className: '',
      html: `<span class="tl" style="font-size:${fontSize}px;line-height:${h}px">${number}</span>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
    });
  }

  /**
   * Cria um L.DivIcon para o label da fazenda
   */
  function createFazendaIcon(codigo, nome, zoom) {
    const baseFz = Math.max(10, Math.min(16, zoom - 1));
    const subFz = Math.max(9, baseFz - 1);

    const line1 = `<span class="fl-code" style="font-size:${baseFz}px">${codigo}</span>`;
    const line2 = nome ? `<span class="fl-nome" style="font-size:${subFz}px">${nome}</span>` : '';

    return L.divIcon({
      className: '',
      html: `<span class="fazenda-lbl">${line1}${line2 ? '<br>' + line2 : ''}</span>`,
      iconSize: [220, nome ? baseFz * 2 + 10 : baseFz + 8],
      iconAnchor: [110, nome ? baseFz + 5 : (baseFz + 8) / 2],
    });
  }

  /**
   * Limpa o cache de posições (útil ao trocar dados)
   */
  function clearCache() {
    _poleCache.clear();
  }

  // API pública
  return {
    getPoleOfInaccessibility,
    getFeatureBBoxArea,
    getFontSize,
    shouldShowLabel,
    createTalhaoIcon,
    createFazendaIcon,
    clearCache,
  };

})();
