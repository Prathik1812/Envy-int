/**
 * Node.js Telemetry Simulator for Environmental Intelligence Network
 * Sends live multi-hazard sensor readings for 3 regional nodes to the backend.
 */

const BACKEND_URL = 'http://127.0.0.1:8000/api/v1/telemetry';
const API_KEY = 'ein_secret_key_2026';

const NODES = [
  {
    node_id: 'ASSAM-001',
    lat: 26.1445,
    lon: 91.7362,
    name: 'Guwahati Brahmaputra Bank',
    baseline_water: 1.25,
    hazard_type: 'flood'
  },
  {
    node_id: 'ASSAM-002',
    lat: 26.1850,
    lon: 91.7820,
    name: 'Kamrup Foothills',
    baseline_water: 0.35,
    hazard_type: 'landslide'
  },
  {
    node_id: 'ASSAM-003',
    lat: 26.1158,
    lon: 91.7086,
    name: 'Dispur Monitoring Post',
    baseline_water: 0.20,
    hazard_type: 'nominal'
  }
];

function generatePacket(node, step) {
  const t = Math.floor(Date.now() / 1000);
  let water_level, rainfall, soil, temp, hum, pm25, overall_risk, severity, reasons, hazards;

  if (node.hazard_type === 'flood') {
    water_level = +(node.baseline_water + 0.7 * Math.sin(step * 0.15) + (Math.random() * 0.08)).toFixed(2);
    rainfall = +(Math.max(0, 32 + 18 * Math.sin(step * 0.2) + (Math.random() * 6 - 3))).toFixed(1);
    soil = +(Math.min(100, 88 + 8 * Math.sin(step * 0.1))).toFixed(1);
    temp = +(27.5 + (Math.random() * 1.5 - 0.75)).toFixed(1);
    hum = +(Math.min(99, 86 + Math.random() * 6)).toFixed(1);
    pm25 = +(20 + Math.random() * 15).toFixed(1);
    overall_risk = +(Math.min(0.98, Math.max(0.25, 0.45 + (water_level / 2.5) * 0.5))).toFixed(2);
    severity = overall_risk >= 0.8 ? 'critical' : overall_risk >= 0.6 ? 'high' : 'medium';
    reasons = [`Brahmaputra water level at ${water_level}m`, `Rainfall intensity ${rainfall}mm/h`];
    hazards = { flood: overall_risk, landslide: +(overall_risk * 0.6).toFixed(2) };
  } else if (node.hazard_type === 'landslide') {
    water_level = +(node.baseline_water + (Math.random() * 0.06 - 0.03)).toFixed(2);
    rainfall = +(Math.max(0, 18 + Math.random() * 8)).toFixed(1);
    soil = +(Math.min(100, 93 + Math.random() * 5)).toFixed(1);
    temp = +(25.8 + Math.random() * 1.2).toFixed(1);
    hum = +(85 + Math.random() * 5).toFixed(1);
    pm25 = +(25 + Math.random() * 10).toFixed(1);
    overall_risk = +(0.65 + 0.12 * Math.sin(step * 0.12)).toFixed(2);
    severity = overall_risk >= 0.65 ? 'high' : 'medium';
    reasons = [`Hillside slope saturation at ${soil}%`, 'Geophone vibration pulse'];
    hazards = { landslide: overall_risk, flood: 0.20 };
  } else {
    water_level = +(node.baseline_water + (Math.random() * 0.02)).toFixed(2);
    rainfall = +(Math.max(0, Math.random() * 1.5)).toFixed(1);
    soil = +(42 + Math.random() * 6).toFixed(1);
    temp = +(29.2 + Math.random() * 1.5).toFixed(1);
    hum = +(60 + Math.random() * 5).toFixed(1);
    pm25 = +(35 + Math.random() * 18).toFixed(1);
    overall_risk = +(0.15 + Math.random() * 0.08).toFixed(2);
    severity = 'low';
    reasons = ['Nominal environmental baseline'];
    hazards = { flood: 0.08, smoke: 0.05, pollution: 0.12 };
  }

  return {
    reading: {
      node_id: node.node_id,
      timestamp: t,
      latitude: node.lat,
      longitude: node.lon,
      water_level_m: water_level,
      rainfall_mm_h: rainfall,
      temperature_c: temp,
      humidity_pct: hum,
      pm25_ug_m3: pm25,
      soil_moisture_pct: soil,
      battery_v: +(4.08 + (Math.random() * 0.04 - 0.02)).toFixed(2)
    },
    risk: {
      severity,
      overall_risk,
      confidence: 0.96,
      hazards,
      reasons
    }
  };
}

async function sendTelemetry(packet) {
  const res = await fetch(BACKEND_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY
    },
    body: JSON.stringify(packet)
  });
  return res.json();
}

async function loop() {
  console.log(`Starting telemetry simulation loop to ${BACKEND_URL}...`);
  let step = 0;
  while (true) {
    for (const node of NODES) {
      const pkt = generatePacket(node, step);
      try {
        const resp = await sendTelemetry(pkt);
        console.log(`[${node.node_id}] Sent -> Status: ${pkt.risk.severity.toUpperCase()} | Risk: ${pkt.risk.overall_risk} | Server:`, resp);
      } catch (e) {
        console.error(`[${node.node_id}] Error connecting to backend:`, e.message);
      }
    }
    step++;
    await new Promise(r => setTimeout(r, 5000));
  }
}

loop();
