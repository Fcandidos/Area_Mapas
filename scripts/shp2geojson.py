#!/usr/bin/env python3
"""
shp2geojson.py
Converte Shapefile (UTM Zone 22S / WGS84) para GeoJSON.
Uso: python3 shp2geojson.py <shp> <dbf> <shx> <output.geojson>
"""

import sys, struct, math, json

def utm_to_latlon(easting, northing, zone_number=22, northern=False):
    """Converte coordenadas UTM Zone 22S para WGS84 lat/lon."""
    k0 = 0.9996; a = 6378137.0; e = 0.0818191908426
    e2 = e*e; e_p2 = e2/(1-e2)
    x = easting - 500000.0
    y = northing if northern else northing - 10000000.0
    M = y/k0
    mu = M/(a*(1-e2/4-3*e2**2/64-5*e2**3/256))
    e1 = (1-math.sqrt(1-e2))/(1+math.sqrt(1-e2))
    phi1 = (mu
        + (3*e1/2 - 27*e1**3/32)*math.sin(2*mu)
        + (21*e1**2/16 - 55*e1**4/32)*math.sin(4*mu)
        + (151*e1**3/96)*math.sin(6*mu)
        + (1097*e1**4/512)*math.sin(8*mu))
    N1 = a/math.sqrt(1-e2*math.sin(phi1)**2)
    T1 = math.tan(phi1)**2; C1 = e_p2*math.cos(phi1)**2
    R1 = a*(1-e2)/(1-e2*math.sin(phi1)**2)**1.5; D = x/(N1*k0)
    lat = phi1 - (N1*math.tan(phi1)/R1)*(
        D**2/2 - (5+3*T1+10*C1-4*C1**2-9*e_p2)*D**4/24
        + (61+90*T1+298*C1+45*T1**2-252*e_p2-3*C1**2)*D**6/720)
    lon_origin = (zone_number-1)*6-180+3
    lon = (D - (1+2*T1+C1)*D**3/6
        + (5-2*C1+28*T1-3*C1**2+8*e_p2+24*T1**2)*D**5/120)/math.cos(phi1)
    return lon_origin+math.degrees(lon), math.degrees(lat)

def fix_str(raw_bytes):
    """Decodifica bytes com fallback latin-1→utf-8."""
    try:
        return raw_bytes.decode('utf-8').strip()
    except:
        try:
            return raw_bytes.decode('latin-1').encode('latin-1').decode('utf-8').strip()
        except:
            return raw_bytes.decode('latin-1', errors='replace').strip()

def read_dbf(filepath):
    """Lê arquivo DBF e retorna lista de dicionários."""
    with open(filepath, 'rb') as f:
        header = f.read(32)
        num_records = struct.unpack('<I', header[4:8])[0]
        header_size = struct.unpack('<H', header[8:10])[0]
        record_size = struct.unpack('<H', header[10:12])[0]
        fields = []
        while True:
            fd = f.read(32)
            if not fd or fd[0] == 0x0D: break
            name = fd[0:11].decode('latin-1').rstrip('\x00')
            ftype = chr(fd[11])
            length = fd[16]
            fields.append((name, ftype, length))
        f.seek(header_size)
        records = []
        for _ in range(num_records):
            rd = f.read(record_size)
            if not rd or len(rd) < record_size: break
            if rd[0:1] == b'*': continue  # deleted record
            rec = {}; offset = 1
            for name, ftype, length in fields:
                rec[name] = fix_str(rd[offset:offset+length])
                offset += length
            records.append(rec)
    return records

def read_shp_polygons(shp_path, shx_path):
    """Lê geometrias do shapefile e converte UTM→WGS84."""
    # Ler índice .shx
    with open(shx_path, 'rb') as f:
        f.seek(24)
        file_length = struct.unpack('>I', f.read(4))[0] * 2
        f.seek(100)
        offsets = []
        while f.tell() < file_length:
            d = f.read(8)
            if len(d) < 8: break
            offsets.append(struct.unpack('>I', d[0:4])[0] * 2)

    polygons = []
    with open(shp_path, 'rb') as f:
        for offset in offsets:
            f.seek(offset + 8)
            raw_type = f.read(4)
            if len(raw_type) < 4:
                polygons.append(None); continue
            shape_type = struct.unpack('<I', raw_type)[0]
            if shape_type == 0:
                polygons.append(None); continue
            if shape_type != 5:
                polygons.append(None); continue
            f.read(32)  # bbox
            num_parts  = struct.unpack('<I', f.read(4))[0]
            num_points = struct.unpack('<I', f.read(4))[0]
            parts  = [struct.unpack('<I', f.read(4))[0] for _ in range(num_parts)]
            points = [struct.unpack('<2d', f.read(16)) for _ in range(num_points)]
            ll = [utm_to_latlon(p[0], p[1]) for p in points]
            rings = []
            for i, start in enumerate(parts):
                end = parts[i+1] if i+1 < len(parts) else num_points
                rings.append([[round(p[0],6), round(p[1],6)] for p in ll[start:end]])
            polygons.append(rings)
    return polygons

def convert(shp_path, dbf_path, shx_path, output_path):
    print(f"Lendo DBF: {dbf_path}")
    records = read_dbf(dbf_path)
    print(f"Lendo SHP: {shp_path}")
    polygons = read_shp_polygons(shp_path, shx_path)

    features = []
    for rec, rings in zip(records, polygons):
        if rings is None: continue
        codigo = rec.get('CODIGO', '')
        talhao = rec.get('TALHAO', '')
        features.append({
            "type": "Feature",
            "properties": {
                "KEY": f"{codigo}_{talhao}",
                "CODIGO": codigo,
                "NOME_FAZENDA": rec.get('NOME_FAZEN', rec.get('NOME_FAZENDA', '')),
                "TALHAO": talhao,
                "AREA": rec.get('AREA', ''),
                "ESTAGIO": rec.get('ESTAGIO', ''),
                "FORNECEDOR": rec.get('FORNECEDOR', ''),
                "COD_NOME": rec.get('COD_NOME', ''),
            },
            "geometry": {"type": "Polygon", "coordinates": rings}
        })

    geojson = {"type": "FeatureCollection", "features": features}
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(geojson, f, ensure_ascii=False)
    return len(features)

if __name__ == '__main__':
    if len(sys.argv) < 5:
        print("Uso: python3 shp2geojson.py <shp> <dbf> <shx> <output.geojson>")
        sys.exit(1)
    n = convert(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
    print(f"{n} features convertidas com sucesso")
