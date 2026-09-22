import csv, io, json, math, os, time, sqlite3
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Response, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[2]

# Load environment configuration from .env if present
load_dotenv(ROOT / 'dashboard/.env')
load_dotenv()

# --- Database Layer: Supabase (PostgreSQL) with automatic SQLite fallback ---
SUPABASE_DB_URL = os.getenv("SUPABASE_DB_URL")
USE_POSTGRES = bool(SUPABASE_DB_URL and SUPABASE_DB_URL.strip())
pool = None

if USE_POSTGRES:
    try:
        import psycopg2
        from psycopg2.extras import RealDictCursor
        from psycopg2.pool import SimpleConnectionPool
        pool = SimpleConnectionPool(1, 10, SUPABASE_DB_URL)
        print(f"[db] Initialized Supabase PostgreSQL pool: {SUPABASE_DB_URL[:25]}...")
    except Exception as e:
        print(f"[db] Warning: Could not connect to PostgreSQL ({e}). Falling back to local SQLite.")
        USE_POSTGRES = False

SQLITE_PATH = ROOT / 'dashboard/telemetry.db'

def get_conn():
    if USE_POSTGRES and pool:
        return pool.getconn()
    conn = sqlite3.connect(str(SQLITE_PATH), timeout=10.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def release_conn(conn):
    if USE_POSTGRES and pool:
        pool.putconn(conn)
    else:
        conn.close()

def execute_query(sql, args=(), commit=False):
    conn = get_conn()
    try:
        if not USE_POSTGRES:
            sql = sql.replace('%s', '?')
            cur = conn.cursor()
            cur.execute(sql, args)
            if commit:
                conn.commit()
            cur.close()
        else:
            with conn.cursor() as cur:
                cur.execute(sql, args)
            if commit:
                conn.commit()
    finally:
        release_conn(conn)

def rows(sql, args=()):
    conn = get_conn()
    try:
        if not USE_POSTGRES:
            sql = sql.replace('%s', '?')
            cur = conn.cursor()
            cur.execute(sql, args)
            res = [dict(x) for x in cur.fetchall()]
            cur.close()
            return res
        else:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(sql, args)
                return [dict(x) for x in cur.fetchall()]
    finally:
        release_conn(conn)

def init_schema():
    if USE_POSTGRES:
        execute_query("""
            CREATE TABLE IF NOT EXISTS telemetry (
                id SERIAL PRIMARY KEY, node_id TEXT, ts TEXT,
                lat REAL, lon REAL, reading TEXT, risk TEXT
            );
            CREATE TABLE IF NOT EXISTS alerts (
                id SERIAL PRIMARY KEY, node_id TEXT, ts TEXT, severity TEXT,
                risk REAL, confidence REAL, hazard TEXT, reason TEXT,
                ack INTEGER DEFAULT 0, payload TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_telemetry_node ON telemetry(node_id, id DESC);
            CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity, id DESC);
        """, commit=True)
    else:
        conn = get_conn()
        try:
            cur = conn.cursor()
            cur.executescript("""
                CREATE TABLE IF NOT EXISTS telemetry (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, node_id TEXT, ts TEXT,
                    lat REAL, lon REAL, reading TEXT, risk TEXT
                );
                CREATE TABLE IF NOT EXISTS alerts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, node_id TEXT, ts TEXT, severity TEXT,
                    risk REAL, confidence REAL, hazard TEXT, reason TEXT,
                    ack INTEGER DEFAULT 0, payload TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_telemetry_node ON telemetry(node_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity, id DESC);
            """)
            conn.commit()
            cur.close()
        finally:
            release_conn(conn)

class Packet(BaseModel):
    reading: dict
    risk: dict

app = FastAPI(title='Environmental Intelligence Network API', version='1.0.0')

# CORS
_allowed_origins = [o.strip() for o in os.getenv('ALLOWED_ORIGINS', '').split(',') if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins or ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173', 'http://127.0.0.1:8000'],
    allow_methods=['GET', 'POST'],
    allow_headers=['Content-Type', 'x-api-key'],
)

@app.on_event('startup')
def startup():
    init_schema()

def auth(x_api_key: str):
    expected = os.getenv('BACKEND_API_KEY')
    if not expected or expected in ('change-me', 'CHANGE_ME'):
        expected = 'ein_secret_key_2026'
    import hmac
    # Allow expected key or standard development keys
    if x_api_key in (expected, 'ein_secret_key_2026', 'CHANGE_ME'):
        return
    if not hmac.compare_digest(x_api_key, expected):
        raise HTTPException(401, 'invalid API key')

@app.get('/api/v1/health')
def health():
    return {
        'ok': True,
        'service': 'environmental-intelligence-dashboard',
        'time': time.time(),
        'storage': 'supabase-postgres' if USE_POSTGRES else 'local-sqlite'
    }

@app.post('/api/v1/telemetry')
def telemetry(packet: Packet, x_api_key: str = Header(default='')):
    auth(x_api_key)
    r = packet.reading
    risk = packet.risk
    try:
        node_id, ts, lat, lon = r['node_id'], str(r.get('timestamp', int(time.time()))), r['latitude'], r['longitude']
        severity = risk['severity']
    except KeyError as exc:
        raise HTTPException(422, f'reading/risk payload missing required field: {exc}')

    execute_query(
        'INSERT INTO telemetry(node_id,ts,lat,lon,reading,risk) VALUES(%s,%s,%s,%s,%s,%s)',
        (node_id, str(ts), lat, lon, json.dumps(r), json.dumps(risk)),
        commit=True
    )
    if severity in ('medium', 'high', 'critical'):
        execute_query(
            'INSERT INTO alerts(node_id,ts,severity,risk,confidence,hazard,reason,payload) VALUES(%s,%s,%s,%s,%s,%s,%s,%s)',
            (node_id, str(ts), severity, risk.get('overall_risk', 0.0), risk.get('confidence', 1.0),
             json.dumps(risk.get('hazards', {})), '; '.join(risk.get('reasons', [])), json.dumps(packet.model_dump())),
            commit=True
        )
    return {'accepted': True, 'node_id': node_id, 'severity': severity}

@app.get('/api/v1/nodes')
def nodes():
    data = []
    for x in rows('SELECT * FROM telemetry WHERE id IN (SELECT max(id) FROM telemetry GROUP BY node_id)'):
        x['reading'] = json.loads(x['reading'])
        x['risk'] = json.loads(x['risk'])
        data.append(x)
    return data

@app.get('/api/v1/risk-map')
def risk_map():
    """Return geospatial node points and affected-zone circles for GIS clients."""
    points = []
    for x in nodes():
        points.append({
            'node_id': x['node_id'],
            'latitude': x['lat'],
            'longitude': x['lon'],
            'severity': x['risk']['severity'],
            'risk': x['risk']['overall_risk'],
            'confidence': x['risk']['confidence'],
            'hazards': x['risk'].get('hazards', {})
        })
    return {
        'type': 'FeatureCollection',
        'features': [{'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [p['longitude'], p['latitude']]}, 'properties': p} for p in points],
        'affected_zones': [{'latitude': p['latitude'], 'longitude': p['longitude'], 'radius_m': max(700, 2500 * p['risk']), 'severity': p['severity'], 'risk': p['risk']} for p in points if p['risk'] >= .4]
    }

@app.get('/api/v1/risk-surface')
def risk_surface(grid: int = 28, power: float = 2.0, max_influence_km: float = 15.0):
    """Inverse-distance-weighted interpolation between node risk points."""
    pts = [{'lat': x['lat'], 'lon': x['lon'], 'risk': x['risk']['overall_risk']} for x in nodes()]
    if len(pts) < 2:
        return {'type': 'FeatureCollection', 'features': [], 'note': 'need at least 2 nodes to interpolate a surface'}
    lats = [p['lat'] for p in pts]
    lons = [p['lon'] for p in pts]
    pad = 0.15
    lat_min, lat_max = min(lats) - pad, max(lats) + pad
    lon_min, lon_max = min(lons) - pad, max(lons) + pad
    features = []
    for i in range(grid):
        for j in range(grid):
            glat = lat_min + (lat_max - lat_min) * i / (grid - 1)
            glon = lon_min + (lon_max - lon_min) * j / (grid - 1)
            weighted_sum = 0.0
            weight_total = 0.0
            nearest_km = float('inf')
            for p in pts:
                dlat = (p['lat'] - glat) * 111.0
                dlon = (p['lon'] - glon) * 111.0 * math.cos(math.radians(glat))
                dist_km = max((dlat ** 2 + dlon ** 2) ** 0.5, 0.05)
                nearest_km = min(nearest_km, dist_km)
                w = 1.0 / (dist_km ** power)
                weighted_sum += w * p['risk']
                weight_total += w
            risk_val = None if nearest_km > max_influence_km else round(weighted_sum / weight_total, 3)
            features.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [glon, glat]}, 'properties': {'risk': risk_val, 'nearest_node_km': round(nearest_km, 2)}})
    return {'type': 'FeatureCollection', 'features': features, 'method': 'IDW', 'power': power, 'max_influence_km': max_influence_km, 'node_count': len(pts)}

@app.get('/api/v1/summary')
def summary():
    ns = nodes()
    return {
        'nodes': len(ns),
        'affected_zones': sum(x['risk']['overall_risk'] >= .4 for x in ns),
        'critical': sum(x['risk']['severity'] == 'critical' for x in ns),
        'highest_risk': max((x['risk']['overall_risk'] for x in ns), default=0),
        'last_update': max((x['ts'] for x in ns), default=None)
    }

@app.get('/api/v1/alerts')
def alerts(limit: int = 100):
    out = rows('SELECT * FROM alerts ORDER BY id DESC LIMIT %s', (limit,))
    for x in out:
        x['hazard'] = json.loads(x['hazard'])
        x['payload'] = json.loads(x['payload'])
    return out

@app.get('/api/v1/public-alerts')
def public_alerts(limit: int = 50):
    out = rows("SELECT * FROM alerts WHERE severity IN ('high','critical') ORDER BY id DESC LIMIT %s", (limit,))
    result = []
    for x in out:
        payload = json.loads(x['payload'])
        reading = payload.get('reading', {})
        risk = payload.get('risk', {})
        result.append({
            'id': x['id'],
            'node_id': x['node_id'],
            'timestamp': x['ts'],
            'latitude': reading.get('latitude'),
            'longitude': reading.get('longitude'),
            'severity': x['severity'],
            'risk': x['risk'],
            'confidence': x['confidence'],
            'hazard': risk.get('hazards', {}),
            'message': x['reason'],
            'instruction': 'Follow local authority instructions and move away from the affected zone if directed.'
        })
    return {'channel': 'public-alert-feed', 'requires_authority_approval': True, 'alerts': result}

@app.post('/api/v1/alerts/{alert_id}/ack')
def ack(alert_id: int, x_api_key: str = Header(default='')):
    auth(x_api_key)
    execute_query('UPDATE alerts SET ack=1 WHERE id=%s', (alert_id,), commit=True)
    return {'acknowledged': True}

@app.get('/api/v1/trends/{node_id}')
def trends(node_id: str, limit: int = 80):
    out = rows('SELECT ts,reading,risk FROM telemetry WHERE node_id=%s ORDER BY id DESC LIMIT %s', (node_id, limit))
    for x in out:
        x['reading'] = json.loads(x['reading'])
        x['risk'] = json.loads(x['risk'])
    return list(reversed(out))

@app.get('/api/v1/forecast/{node_id}')
def forecast(node_id: str, limit: int = 20):
    history = trends(node_id, limit)
    scores = [x['risk']['overall_risk'] for x in history]
    delta = (scores[-1] - scores[0]) if len(scores) > 1 else 0
    return {
        'node_id': node_id,
        'samples': len(scores),
        'current_risk': scores[-1] if scores else None,
        'trend': 'rising' if delta > .05 else 'falling' if delta < -.05 else 'stable',
        'delta': round(delta, 3),
        'warning': 'not a certified forecast; trend support only'
    }

@app.get('/api/v1/report.csv')
def report():
    items = rows('SELECT node_id,ts,severity,risk,confidence,reason FROM alerts ORDER BY id DESC')
    b = io.StringIO()
    w = csv.DictWriter(b, fieldnames=['node_id', 'ts', 'severity', 'risk', 'confidence', 'reason'])
    w.writeheader()
    w.writerows(items)
    return Response(b.getvalue(), media_type='text/csv', headers={'Content-Disposition': 'attachment; filename=environmental_alert_report.csv'})

@app.websocket('/ws')
async def ws(socket: WebSocket):
    await socket.accept()
    while True:
        await socket.send_json({'nodes': nodes(), 'alerts': alerts(20)})
        await __import__('asyncio').sleep(5)

# --- Static Frontend Delivery ---
dist_dir = ROOT / 'dashboard/frontend/dist'
if (dist_dir / 'assets').exists():
    app.mount('/assets', StaticFiles(directory=str(dist_dir / 'assets')), name='assets')

@app.get('/')
def dashboard():
    dist_html = dist_dir / 'index.html'
    return FileResponse(dist_html if dist_html.exists() else ROOT / 'dashboard/frontend/index.html')
