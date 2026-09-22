import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const DASHBOARD_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(DASHBOARD_DIR, 'frontend/dist');
const DB_PATH = path.resolve(DASHBOARD_DIR, 'telemetry.db');

// --- Load .env helper ---
function loadEnv() {
  const envPath = path.resolve(DASHBOARD_DIR, '.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}
loadEnv();

const PORT = Number(process.env.PORT || 8000);
const EXPECTED_API_KEY = process.env.BACKEND_API_KEY || 'ein_secret_key_2026';
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_ANON_KEY || '';

if (SUPABASE_URL && SUPABASE_KEY) {
  console.log(`[supabase] Cloud synchronization ACTIVE -> ${SUPABASE_URL}`);
} else {
  console.log(`[supabase] Cloud sync idle (add SUPABASE_URL & SUPABASE_KEY in .env to mirror data to Supabase)`);
}

async function syncToSupabase(packet, severity) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  const r = packet.reading || {};
  const risk = packet.risk || {};
  const row = {
    node_id: r.node_id || 'UNKNOWN',
    ts: String(r.timestamp || Math.floor(Date.now() / 1000)),
    lat: Number(r.latitude || 0),
    lon: Number(r.longitude || 0),
    reading: JSON.stringify(r),
    risk: JSON.stringify(risk)
  };

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/telemetry`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(row)
    });
    if (res.ok) {
      console.log(`[supabase] Synced telemetry for ${row.node_id}`);
    } else {
      console.warn(`[supabase] Sync warning: HTTP ${res.status}`);
    }

    if (['medium', 'high', 'critical'].includes(severity)) {
      const alertRow = {
        node_id: row.node_id,
        ts: row.ts,
        severity,
        risk: Number(risk.overall_risk || 0),
        confidence: Number(risk.confidence || 1.0),
        hazard: JSON.stringify(risk.hazards || {}),
        reason: (risk.reasons || []).join('; '),
        ack: 0,
        payload: JSON.stringify(packet)
      };
      await fetch(`${SUPABASE_URL}/rest/v1/alerts`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify(alertRow)
      });
    }
  } catch (err) {
    console.error(`[supabase] Network sync error: ${err.message}`);
  }
}

// --- Initialize SQLite Database ---
const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id TEXT,
    ts TEXT,
    lat REAL,
    lon REAL,
    reading TEXT,
    risk TEXT
  );
  CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id TEXT,
    ts TEXT,
    severity TEXT,
    risk REAL,
    confidence REAL,
    hazard TEXT,
    reason TEXT,
    ack INTEGER DEFAULT 0,
    payload TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_telemetry_node ON telemetry(node_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity, id DESC);
`);

console.log(`[db] SQLite initialized at: ${DB_PATH}`);

// --- Prepared Statements ---
const stmtInsertTelemetry = db.prepare(`
  INSERT INTO telemetry (node_id, ts, lat, lon, reading, risk)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtInsertAlert = db.prepare(`
  INSERT INTO alerts (node_id, ts, severity, risk, confidence, hazard, reason, payload)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);
const stmtGetLatestNodes = db.prepare(`
  SELECT * FROM telemetry WHERE id IN (SELECT max(id) FROM telemetry GROUP BY node_id)
`);
const stmtGetAlerts = db.prepare(`
  SELECT * FROM alerts ORDER BY id DESC LIMIT ?
`);
const stmtGetPublicAlerts = db.prepare(`
  SELECT * FROM alerts WHERE severity IN ('high', 'critical') ORDER BY id DESC LIMIT ?
`);
const stmtAckAlert = db.prepare(`
  UPDATE alerts SET ack = 1 WHERE id = ?
`);
const stmtGetTrends = db.prepare(`
  SELECT ts, reading, risk FROM telemetry WHERE node_id = ? ORDER BY id DESC LIMIT ?
`);
const stmtAllAlertsForReport = db.prepare(`
  SELECT node_id, ts, severity, risk, confidence, reason FROM alerts ORDER BY id DESC
`);

// --- Helper Functions ---
function getNodes() {
  const rows = stmtGetLatestNodes.all();
  return rows.map(r => ({
    ...r,
    reading: JSON.parse(r.reading),
    risk: JSON.parse(r.risk)
  }));
}

function calculateRiskSurface(nodes, grid = 28, power = 2.0, maxInfluenceKm = 15.0) {
  const pts = nodes.map(n => ({
    lat: Number(n.lat),
    lon: Number(n.lon),
    risk: Number(n.risk?.overall_risk || 0)
  })).filter(p => !isNaN(p.lat) && !isNaN(p.lon));

  if (pts.length < 2) {
    return { type: 'FeatureCollection', features: [], note: 'need at least 2 nodes to interpolate a surface' };
  }

  const lats = pts.map(p => p.lat);
  const lons = pts.map(p => p.lon);
  const pad = 0.15;
  const latMin = Math.min(...lats) - pad;
  const latMax = Math.max(...lats) + pad;
  const lonMin = Math.min(...lons) - pad;
  const lonMax = Math.max(...lons) + pad;
  const features = [];

  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const glat = latMin + ((latMax - latMin) * i) / (grid - 1);
      const glon = lonMin + ((lonMax - lonMin) * j) / (grid - 1);
      let weightedSum = 0.0;
      let weightTotal = 0.0;
      let nearestKm = Infinity;

      for (const p of pts) {
        const dlat = (p.lat - glat) * 111.0;
        const dlon = (p.lon - glon) * 111.0 * Math.cos((glat * Math.PI) / 180.0);
        const distKm = Math.max(Math.sqrt(dlat * dlat + dlon * dlon), 0.05);
        if (distKm < nearestKm) nearestKm = distKm;
        const w = 1.0 / Math.pow(distKm, power);
        weightedSum += w * p.risk;
        weightTotal += w;
      }

      const riskVal = nearestKm > maxInfluenceKm ? null : Math.round((weightedSum / weightTotal) * 1000) / 1000;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [glon, glat] },
        properties: {
          risk: riskVal,
          nearest_node_km: Math.round(nearestKm * 100) / 100
        }
      });
    }
  }

  return {
    type: 'FeatureCollection',
    features,
    method: 'IDW',
    power,
    max_influence_km: maxInfluenceKm,
    node_count: pts.length
  };
}

// --- MIME Types for Static Serving ---
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// --- HTTP Request Handler ---
const server = http.createServer((req, res) => {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  // JSON responder helper
  const sendJson = (statusCode, data) => {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };

  // Helper to read JSON request body
  const readBody = (callback) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const json = body ? JSON.parse(body) : {};
        callback(null, json);
      } catch (err) {
        callback(err);
      }
    });
  };

  // --- API Routes ---
  if (pathname === '/api/v1/health') {
    sendJson(200, {
      ok: true,
      service: 'environmental-intelligence-dashboard-nodejs',
      time: Date.now() / 1000,
      storage: 'node:sqlite'
    });
    return;
  }

  if (pathname === '/api/v1/telemetry' && req.method === 'POST') {
    const apiKey = req.headers['x-api-key'];
    if (apiKey && apiKey !== EXPECTED_API_KEY && apiKey !== 'CHANGE_ME' && apiKey !== 'ein_secret_key_2026') {
      sendJson(401, { error: 'invalid API key' });
      return;
    }

    readBody((err, packet) => {
      if (err || !packet.reading || !packet.risk) {
        sendJson(422, { error: 'reading/risk payload missing required fields' });
        return;
      }

      const r = packet.reading;
      const risk = packet.risk;
      const nodeId = r.node_id || 'UNKNOWN';
      const ts = String(r.timestamp || Math.floor(Date.now() / 1000));
      const lat = Number(r.latitude || 0);
      const lon = Number(r.longitude || 0);
      const severity = risk.severity || 'low';

      stmtInsertTelemetry.run(nodeId, ts, lat, lon, JSON.stringify(r), JSON.stringify(risk));

      if (['medium', 'high', 'critical'].includes(severity)) {
        const overallRisk = Number(risk.overall_risk || 0);
        const confidence = Number(risk.confidence || 1.0);
        const hazardJson = JSON.stringify(risk.hazards || {});
        const reasonStr = (risk.reasons || []).join('; ');
        stmtInsertAlert.run(nodeId, ts, severity, overallRisk, confidence, hazardJson, reasonStr, JSON.stringify(packet));
      }

      // Asynchronously sync to Supabase Cloud if configured in .env
      syncToSupabase(packet, severity);

      sendJson(200, { accepted: true, node_id: nodeId, severity });
    });
    return;
  }

  if (pathname === '/api/v1/nodes' && req.method === 'GET') {
    sendJson(200, getNodes());
    return;
  }

  if (pathname === '/api/v1/risk-surface' && req.method === 'GET') {
    const grid = Number(parsedUrl.searchParams.get('grid')) || 28;
    const power = Number(parsedUrl.searchParams.get('power')) || 2.0;
    const maxInfluenceKm = Number(parsedUrl.searchParams.get('max_influence_km')) || 15.0;
    sendJson(200, calculateRiskSurface(getNodes(), grid, power, maxInfluenceKm));
    return;
  }

  if (pathname === '/api/v1/alerts' && req.method === 'GET') {
    const limit = Number(parsedUrl.searchParams.get('limit')) || 100;
    const rawAlerts = stmtGetAlerts.all(limit);
    const alerts = rawAlerts.map(a => ({
      ...a,
      hazard: JSON.parse(a.hazard || '{}'),
      payload: JSON.parse(a.payload || '{}')
    }));
    sendJson(200, alerts);
    return;
  }

  if (pathname === '/api/v1/summary' && req.method === 'GET') {
    const ns = getNodes();
    sendJson(200, {
      nodes: ns.length,
      affected_zones: ns.filter(n => Number(n.risk?.overall_risk || 0) >= 0.4).length,
      critical: ns.filter(n => n.risk?.severity === 'critical').length,
      highest_risk: ns.length ? Math.max(...ns.map(n => Number(n.risk?.overall_risk || 0))) : 0,
      last_update: ns.length ? ns[0].ts : null
    });
    return;
  }

  if (pathname.startsWith('/api/v1/trends/') && req.method === 'GET') {
    const nodeId = pathname.split('/')[4];
    const limit = Number(parsedUrl.searchParams.get('limit')) || 80;
    const rows = stmtGetTrends.all(nodeId, limit).map(row => ({
      ts: row.ts,
      reading: JSON.parse(row.reading),
      risk: JSON.parse(row.risk)
    }));
    sendJson(200, rows.reverse());
    return;
  }

  if (pathname.startsWith('/api/v1/alerts/') && pathname.endsWith('/ack') && req.method === 'POST') {
    const alertId = Number(pathname.split('/')[4]);
    stmtAckAlert.run(alertId);
    sendJson(200, { acknowledged: true });
    return;
  }

  if (pathname === '/api/v1/report.csv' && req.method === 'GET') {
    const items = stmtAllAlertsForReport.all();
    let csv = 'node_id,ts,severity,risk,confidence,reason\n';
    for (const it of items) {
      csv += `"${it.node_id}","${it.ts}","${it.severity}",${it.risk},${it.confidence},"${(it.reason || '').replace(/"/g, '""')}"\n`;
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename=environmental_alert_report.csv'
    });
    res.end(csv);
    return;
  }

  // --- Serve React Static Frontend ---
  let filePath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(filePath)) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  if (fs.existsSync(filePath)) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  sendJson(404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`=======================================================`);
  console.log(` Environmental Intelligence Network (Node.js + React)`);
  console.log(` Server running on http://127.0.0.1:${PORT}`);
  console.log(` Open http://localhost:${PORT} in your web browser`);
  console.log(`=======================================================`);
});
