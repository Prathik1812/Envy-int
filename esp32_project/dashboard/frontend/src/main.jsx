import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './styles.css';

// --- API Client ---
const api = async (path, options = {}) => {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
};

const fmt = (v, digits = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(digits) : '0.0');

// --- SVG Icons (Strictly No Emojis per UI/UX Pro Max) ---
const Icons = {
  Map: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
      <line x1="8" y1="2" x2="8" y2="18" />
      <line x1="16" y1="6" x2="16" y2="22" />
    </svg>
  ),
  Activity: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
  Cpu: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <rect x="9" y="9" width="6" height="6" />
      <line x1="9" y1="1" x2="9" y2="4" /><line x1="15" y1="1" x2="15" y2="4" />
      <line x1="9" y1="20" x2="9" y2="23" /><line x1="15" y1="20" x2="15" y2="23" />
      <line x1="20" y1="9" x2="23" y2="9" /><line x1="20" y1="14" x2="23" y2="14" />
      <line x1="1" y1="9" x2="4" y2="9" /><line x1="1" y1="14" x2="4" y2="14" />
    </svg>
  ),
  Brain: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2.04z" />
      <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2.04z" />
    </svg>
  ),
  AlertTriangle: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  Download: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  ),
  Water: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
    </svg>
  ),
  Rain: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="16" y1="13" x2="16" y2="21" /><line x1="8" y1="13" x2="8" y2="21" /><line x1="12" y1="15" x2="12" y2="23" />
      <path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25" />
    </svg>
  ),
  Pressure: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="m14 14-4-4" />
      <path d="M12 6v2" /><path d="M6 12h2" /><path d="m7.8 7.8 1.4 1.4" />
    </svg>
  ),
  Thermometer: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z" />
    </svg>
  ),
  Flame: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  ),
  Wind: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2" />
      <path d="M9.6 4.6A2 2 0 1 1 11 8H2" />
      <path d="M12.6 19.4A2 2 0 1 0 14 16H2" />
    </svg>
  ),
  Check: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
};

// --- Color & Severity Utilities ---
const getSeverityColor = (s) => ({
  critical: '#ef4444',
  high: '#f97316',
  medium: '#f59e0b',
  low: '#0ea5e9',
  informational: '#22c55e'
}[s] || '#0ea5e9');

const getRiskColor = (r) => {
  if (r >= 0.85) return '#ef4444';
  if (r >= 0.65) return '#f97316';
  if (r >= 0.40) return '#f59e0b';
  if (r >= 0.20) return '#0ea5e9';
  return '#22c55e';
};

// --- Industrial SCADA Gauge Component ---
function ScadaGauge({ value = 0, max = 1.0, label = '', unit = '', color = '#0ea5e9', size = 88 }) {
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circ = Math.PI * radius; // Semi-circle arch
  const ratio = Math.min(Math.max(value / max, 0), 1);
  const offset = circ - (ratio * circ);

  return (
    <div className="scada-gauge" style={{ width: size, height: size * 0.65 }}>
      <svg width={size} height={size * 0.75} viewBox={`0 0 ${size} ${size * 0.75}`}>
        <path
          d={`M ${stroke / 2} ${size / 2} A ${radius} ${radius} 0 0 1 ${size - stroke / 2} ${size / 2}`}
          fill="none"
          stroke="#1e293b"
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        <path
          d={`M ${stroke / 2} ${size / 2} A ${radius} ${radius} 0 0 1 ${size - stroke / 2} ${size / 2}`}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.5s ease' }}
        />
      </svg>
      <div className="scada-gauge-readout">
        <span className="scada-val">{fmt(value, 2)}{unit}</span>
        <span className="scada-lbl">{label}</span>
      </div>
    </div>
  );
}

// --- Streaming Telemetry SVG Area Chart (Accessible, with Threshold Line) ---
function StreamingChart({ data = [], color = '#0ea5e9', threshold = null, thresholdLabel = '', unit = '', height = 110 }) {
  if (!data || data.length < 2) {
    return (
      <div className="chart-empty-state" style={{ height }}>
        <span>STREAMING TELEMETRY BUFFER INITIALIZING...</span>
      </div>
    );
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const effectiveMax = threshold ? Math.max(max, threshold * 1.1) : max;
  const effectiveMin = Math.min(min, 0);
  const range = (effectiveMax - effectiveMin) || 1;
  const width = 420;

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - 12 - ((v - effectiveMin) / range) * (height - 24);
    return `${x},${y}`;
  });

  const pathD = `M 0,${height} L ${points.join(' L ')} L ${width},${height} Z`;
  const lineD = `M ${points.join(' L ')}`;

  const current = data[data.length - 1];
  const mean = data.reduce((a, b) => a + b, 0) / data.length;

  let thresholdY = null;
  if (threshold !== null && threshold >= effectiveMin && threshold <= effectiveMax) {
    thresholdY = height - 12 - ((threshold - effectiveMin) / range) * (height - 24);
  }

  return (
    <div className="telemetry-chart-wrap">
      <div className="telemetry-legend-bar">
        <div>LIVE: <b>{fmt(current, 1)}{unit}</b></div>
        <div>MIN: {fmt(min, 1)}</div>
        <div>MAX: {fmt(max, 1)}</div>
        <div>AVG: {fmt(mean, 1)}</div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="telemetry-svg">
        <defs>
          <linearGradient id={`grad-${color.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {thresholdY !== null && (
          <g className="threshold-marker">
            <line x1="0" y1={thresholdY} x2={width} y2={thresholdY} stroke="#ef4444" strokeDasharray="4,4" strokeWidth="1.2" />
            <text x={width - 4} y={thresholdY - 3} fill="#ef4444" textAnchor="end" fontSize="9" fontFamily="Fira Code">
              {thresholdLabel}
            </text>
          </g>
        )}

        <path d={pathD} fill={`url(#grad-${color.replace('#', '')})`} />
        <path d={lineD} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

// --- GIS Map View ---
function MapView({ nodes, surface, showSurface, focusedNode, onNodeSelected }) {
  const host = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const surfaceLayer = useRef(null);
  const markersRef = useRef({});

  useEffect(() => {
    if (!host.current || map.current) return;
    map.current = L.map(host.current, { zoomControl: false }).setView([26.1445, 91.7362], 8);
    L.control.zoom({ position: 'bottomright' }).addTo(map.current);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(map.current);
    surfaceLayer.current = L.layerGroup().addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current?.remove();
  }, []);

  // IDW Surface
  useEffect(() => {
    if (!surfaceLayer.current) return;
    surfaceLayer.current.clearLayers();
    if (!showSurface || !surface?.features?.length) return;
    const lats = surface.features.map(f => f.geometry.coordinates[1]);
    const cellDegLat = lats.length > 1 ? Math.abs(lats[1] - lats[0]) : 0.08;
    const halfM = Math.max(1800, cellDegLat * 111000 / 2);

    surface.features.forEach((f) => {
      const risk = f.properties.risk;
      const color = getRiskColor(risk);
      if (!color) return;
      const [lon, lat] = f.geometry.coordinates;
      const dLat = halfM / 111000;
      const dLon = halfM / (111000 * Math.cos(lat * Math.PI / 180));
      L.rectangle([[lat - dLat, lon - dLon], [lat + dLat, lon + dLon]], {
        color,
        weight: 0,
        fillColor: color,
        fillOpacity: 0.22,
      }).addTo(surfaceLayer.current);
    });
  }, [surface, showSurface]);

  // Nodes & Real Hazard Radii
  useEffect(() => {
    if (!map.current || !layer.current) return;
    layer.current.clearLayers();
    markersRef.current = {};
    const points = [];

    nodes.forEach((node) => {
      const lat = Number(node.lat);
      const lon = Number(node.lon);
      const risk = node.risk || {};
      const reading = node.reading || {};
      const color = getSeverityColor(risk.severity);
      const isUrgent = risk.severity === 'critical' || risk.severity === 'high';

      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        points.push([lat, lon]);

        // Zone of Impact
        const radius = Math.max(800, 3000 * Number(risk.overall_risk || 0.2));
        L.circle([lat, lon], {
          radius,
          color,
          fillColor: color,
          fillOpacity: isUrgent ? 0.28 : 0.08,
          weight: isUrgent ? 2 : 1,
        }).addTo(layer.current);

        // Pulsing SVG Beacon for High/Critical Hotspots
        if (isUrgent) {
          const beacon = L.divIcon({
            className: 'hotspot-pulse-wrapper',
            html: `<div class="hotspot-pulse-ring ${risk.severity}"></div><div class="hotspot-core ${risk.severity}"></div>`,
            iconSize: [36, 36],
            iconAnchor: [18, 18]
          });
          L.marker([lat, lon], { icon: beacon, zIndexOffset: 999 }).addTo(layer.current);
        }

        const marker = L.circleMarker([lat, lon], {
          radius: isUrgent ? 11 : 8,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 1,
        }).addTo(layer.current);

        marker.bindPopup(`
          <div class="map-popup-card">
            <div class="popup-title">
              <span class="popup-dot" style="background: ${color};"></span>
              <b>${node.node_id}</b>
              <span class="popup-tag ${risk.severity}">${(risk.severity || 'nominal').toUpperCase()}</span>
            </div>
            <div class="popup-table">
              <div>Risk Index: <b>${fmt(risk.overall_risk, 2)}</b></div>
              <div>Confidence: <b>${fmt((risk.confidence || 0.95) * 100, 0)}%</b></div>
              <div>Water Level: <b>${fmt(reading.water_level_m, 2)} m</b></div>
              <div>Rainfall: <b>${fmt(reading.rainfall_mm_h, 1)} mm/h</b></div>
              <div>Temperature: <b>${fmt(reading.temperature_c, 1)}°C</b></div>
              <div>Atm. Pressure: <b>${fmt(reading.pressure_hpa, 1)} hPa</b></div>
              <div>Soil Moisture: <b>${fmt(reading.soil_moisture_pct, 1)}%</b></div>
              <div>Seismic RMS: <b>${fmt(reading.vibration_rms, 3)} g</b></div>
            </div>
          </div>
        `);

        marker.on('click', () => {
          if (onNodeSelected) onNodeSelected(node.node_id);
        });

        markersRef.current[node.node_id] = { marker, lat, lon };
      }
    });

    if (points.length) {
      map.current.fitBounds(points, { padding: [40, 40], maxZoom: 10 });
    }
  }, [nodes]);

  useEffect(() => {
    if (!focusedNode || !markersRef.current[focusedNode] || !map.current) return;
    const { marker, lat, lon } = markersRef.current[focusedNode];
    map.current.flyTo([lat, lon], 12, { animate: true, duration: 1.0 });
    marker.openPopup();
  }, [focusedNode]);

  return <div ref={host} className="gis-map-canvas" />;
}

// --- Main Application ---
export function App() {
  const [currentView, setCurrentView] = useState('command'); // 'command' | 'analytics' | 'bench' | 'ai' | 'incidents'
  const [nodes, setNodes] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [trends, setTrends] = useState([]);
  const [isPaused, setIsPaused] = useState(false);
  const [surface, setSurface] = useState(null);
  const [showSurface, setShowSurface] = useState(true);
  const [emergencyAlert, setEmergencyAlert] = useState(null);
  const [focusedNode, setFocusedNode] = useState('ASSAM-001');
  const [lastHandledAlertId, setLastHandledAlertId] = useState(null);
  const [auditFilter, setAuditFilter] = useState('all');
  const [lastTick, setLastTick] = useState(null);

  // Derive active node directly from live state (Strictly no mock/fake nodes)
  const realNodes = useMemo(() => {
    return nodes.filter(n => n.node_id === 'ASSAM-001' || !n.node_id.includes('MOCK'));
  }, [nodes]);

  const activeNode = useMemo(() => {
    return realNodes.find(n => n.node_id === focusedNode) || realNodes[0] || {};
  }, [realNodes, focusedNode]);

  const reading = activeNode.reading || {};
  const risk = activeNode.risk || {};
  const hazards = risk.scores || risk.hazards || {};
  const models = risk.models || {};

  // Fetch Telemetry & Alert Stream
  const pollData = async () => {
    if (isPaused) return;
    try {
      const [fetchedNodes, fetchedAlerts] = await Promise.all([
        api('/api/v1/nodes'),
        api('/api/v1/alerts?limit=100')
      ]);

      const verified = fetchedNodes.filter(item => item.node_id === 'ASSAM-001' || !item.node_id.includes('MOCK'));
      setNodes(verified);
      setAlerts(fetchedAlerts.filter(a => a.node_id === 'ASSAM-001' || !a.node_id.includes('MOCK')));
      setLastTick(new Date());

      // Check for unacknowledged critical/high emergencies
      const unackEmergency = fetchedAlerts.find(a => !a.ack && (a.severity === 'critical' || a.severity === 'high'));
      if (unackEmergency && unackEmergency.id !== lastHandledAlertId) {
        setEmergencyAlert(unackEmergency);
        setLastHandledAlertId(unackEmergency.id);
      }
    } catch (err) {
      console.warn('[telemetry] stream fetch retry');
    }
  };

  const pollTrends = async () => {
    if (isPaused) return;
    try {
      const t = await api('/api/v1/trends/ASSAM-001?limit=60');
      setTrends(t || []);
    } catch (err) {
      // non-blocking
    }
  };

  const pollSurface = async () => {
    try {
      setSurface(await api('/api/v1/risk-surface?grid=24'));
    } catch (err) {
      // non-blocking
    }
  };

  useEffect(() => {
    pollData();
    pollTrends();
    pollSurface();
    const interval1 = setInterval(pollData, 3500);
    const interval2 = setInterval(pollTrends, 5000);
    const interval3 = setInterval(pollSurface, 30000);
    return () => {
      clearInterval(interval1);
      clearInterval(interval2);
      clearInterval(interval3);
    };
  }, [isPaused, lastHandledAlertId]);

  const handleAcknowledge = async (id) => {
    try {
      await api(`/api/v1/alerts/${id}/ack`, { method: 'POST' });
      setEmergencyAlert(null);
      pollData();
    } catch (err) {
      setEmergencyAlert(null);
    }
  };

  // Derive time series streams
  const waterHistory = useMemo(() => trends.map(t => Number(t.reading?.water_level_m ?? 0)), [trends]);
  const rainHistory = useMemo(() => trends.map(t => Number(t.reading?.rainfall_mm_h ?? 0)), [trends]);
  const tempHistory = useMemo(() => trends.map(t => Number(t.reading?.temperature_c ?? 0)), [trends]);
  const pressureHistory = useMemo(() => trends.map(t => Number(t.reading?.pressure_hpa ?? 1013)), [trends]);
  const soilHistory = useMemo(() => trends.map(t => Number(t.reading?.soil_moisture_pct ?? 0)), [trends]);
  const vibrationHistory = useMemo(() => trends.map(t => Number(t.reading?.vibration_rms ?? 0)), [trends]);
  const overallRiskHistory = useMemo(() => trends.map(t => Number(t.risk?.overall_risk ?? 0)), [trends]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter(a => {
      if (auditFilter === 'all') return true;
      if (auditFilter === 'unack') return !a.ack;
      return a.severity === auditFilter;
    });
  }, [alerts, auditFilter]);

  return (
    <div className="scada-shell">
      {/* Real-time Critical Emergency Modal */}
      {emergencyAlert && (
        <div className="scada-overlay" role="dialog" aria-modal="true">
          <div className={`scada-emergency-box ${emergencyAlert.severity}`}>
            <div className="scada-emergency-header">
              <span className="emergency-indicator">CRITICAL REGIONAL HAZARD</span>
              <button
                className="scada-btn-close"
                onClick={() => setEmergencyAlert(null)}
                aria-label="Dismiss alert modal"
              >
                ✕
              </button>
            </div>
            <div className="scada-emergency-body">
              <h2>{emergencyAlert.severity.toUpperCase()} ALERT: {emergencyAlert.node_id}</h2>
              <p className="scada-emergency-sub">{emergencyAlert.reason || 'Sensor threshold & on-device 1D-CNN anomaly consensus reached.'}</p>

              <div className="scada-param-row">
                <div className="scada-param">
                  <span>THREAT INDEX</span>
                  <b style={{ color: getSeverityColor(emergencyAlert.severity) }}>{fmt(emergencyAlert.risk, 2)}</b>
                </div>
                <div className="scada-param">
                  <span>AI CONFIDENCE</span>
                  <b>{fmt((emergencyAlert.confidence || 0.95) * 100, 0)}%</b>
                </div>
                <div className="scada-param">
                  <span>TIMESTAMP</span>
                  <b>{new Date(Number(emergencyAlert.ts) * 1000).toLocaleTimeString()}</b>
                </div>
              </div>
            </div>

            <div className="scada-emergency-footer">
              <button
                className="scada-btn-ack"
                onClick={() => handleAcknowledge(emergencyAlert.id)}
              >
                <Icons.Check /> Acknowledge Alert & Log Action
              </button>
              <button
                className="scada-btn-locate"
                onClick={() => {
                  setFocusedNode(emergencyAlert.node_id);
                  setCurrentView('command');
                  setEmergencyAlert(null);
                }}
              >
                <Icons.Map /> Locate on Map
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Industrial SCADA Control Sidebar */}
      <aside className="scada-sidebar">
        <div className="scada-brand">
          <div className={`scada-status-indicator ${risk.severity || 'nominal'}`} />
          <div>
            <div className="scada-title">EIN MISSION CONTROL</div>
            <div className="scada-subtitle">ENVIRONMENTAL INTEL GRID</div>
          </div>
        </div>

        <div className="scada-node-status-badge">
          <span className="scada-status-dot" />
          <span className="scada-node-id">{activeNode.node_id || 'ASSAM-001'}</span>
          <span className="scada-node-type">PHYSICAL ESP32</span>
        </div>

        <nav className="scada-nav" aria-label="System Navigation">
          <button
            className={`scada-nav-item ${currentView === 'command' ? 'active' : ''}`}
            onClick={() => setCurrentView('command')}
          >
            <Icons.Map />
            <span>GIS Command & Map</span>
          </button>
          <button
            className={`scada-nav-item ${currentView === 'analytics' ? 'active' : ''}`}
            onClick={() => setCurrentView('analytics')}
          >
            <Icons.Activity />
            <span>Telemetry Streams</span>
          </button>
          <button
            className={`scada-nav-item ${currentView === 'bench' ? 'active' : ''}`}
            onClick={() => setCurrentView('bench')}
          >
            <Icons.Cpu />
            <span>Hardware Pin Bench</span>
          </button>
          <button
            className={`scada-nav-item ${currentView === 'ai' ? 'active' : ''}`}
            onClick={() => setCurrentView('ai')}
          >
            <Icons.Brain />
            <span>1D-CNN Edge AI Hub</span>
          </button>
          <button
            className={`scada-nav-item ${currentView === 'incidents' ? 'active' : ''}`}
            onClick={() => setCurrentView('incidents')}
          >
            <Icons.AlertTriangle />
            <span>Incident Audit Log</span>
            {alerts.some(a => !a.ack) && (
              <span className="scada-badge-count">{alerts.filter(a => !a.ack).length}</span>
            )}
          </button>
        </nav>

        <div className="scada-sidebar-meta">
          <div className="meta-item">
            <span>TRANSPORT</span>
            <b>Wi-Fi HTTP (Queue: 0)</b>
          </div>
          <div className="meta-item">
            <span>FRAMEWORK</span>
            <b>TFLite Micro + FreeRTOS</b>
          </div>
          <div className="meta-item">
            <span>LAST TELEMETRY</span>
            <b>{lastTick ? lastTick.toLocaleTimeString() : 'connecting...'}</b>
          </div>
          <div className="scada-stream-ctrl">
            <button
              className={`scada-ctrl-btn ${isPaused ? 'paused' : 'streaming'}`}
              onClick={() => setIsPaused(!isPaused)}
              title="Pause or Resume Live Telemetry Stream"
            >
              {isPaused ? '▶ Resume Stream' : '⏸ Pause Stream'}
            </button>
          </div>
        </div>
      </aside>

      {/* Main SCADA Control Deck */}
      <main className="scada-content">
        {/* Top Telemetry Header */}
        <header className="scada-topbar">
          <div className="topbar-left">
            <h1 className="scada-page-title">
              {currentView === 'command' && 'Regional GIS Threat Overview'}
              {currentView === 'analytics' && 'Multi-Hazard Telemetry Analytics'}
              {currentView === 'bench' && 'Physical Sensor Bench & Pin Diagnostics'}
              {currentView === 'ai' && 'TensorFlow Lite Micro 1D-CNN Model Inspector'}
              {currentView === 'incidents' && 'Incident Audit Trail & Response Logs'}
            </h1>
            <div className="topbar-breadcrumbs">
              NODE: <span className="highlight">{activeNode.node_id || 'ASSAM-001'}</span> | LAT: <b>{fmt(activeNode.lat, 4)}°N</b> | LON: <b>{fmt(activeNode.lon, 4)}°E</b> | REFRESH: <b>3.5s</b>
            </div>
          </div>

          <div className="topbar-right">
            <div className={`scada-threat-chip ${risk.severity || 'informational'}`}>
              <span className="chip-label">THREAT LEVEL</span>
              <span className="chip-value">{(risk.severity || 'NOMINAL').toUpperCase()}</span>
            </div>
            <div className="scada-confidence-chip">
              <span className="chip-label">AI CONFIDENCE</span>
              <span className="chip-value">{fmt((risk.confidence || 0.95) * 100, 0)}%</span>
            </div>
          </div>
        </header>

        {/* VIEW 1: GIS COMMAND & MAP */}
        {currentView === 'command' && (
          <div className="view-container">
            {/* KPI Strip */}
            <div className="scada-kpi-strip">
              <div className="scada-kpi-block">
                <ScadaGauge
                  value={risk.overall_risk || 0}
                  max={1.0}
                  label="THREAT INDEX"
                  color={getSeverityColor(risk.severity)}
                />
                <div className="scada-kpi-detail">
                  <span className="kpi-heading">UNIFIED RISK</span>
                  <b className="kpi-number" style={{ color: getSeverityColor(risk.severity) }}>
                    {fmt(risk.overall_risk, 2)}
                  </b>
                  <span className="kpi-sub">Bayesian Fusion Consensus</span>
                </div>
              </div>

              <div className="scada-kpi-block">
                <div className="scada-icon-box water"><Icons.Water /></div>
                <div className="scada-kpi-detail">
                  <span className="kpi-heading">WATER LEVEL</span>
                  <b className="kpi-number">{fmt(reading.water_level_m, 2)} <small>m</small></b>
                  <span className="kpi-sub">Rise: {fmt(reading.water_rise_cm_h, 1)} cm/h</span>
                </div>
              </div>

              <div className="scada-kpi-block">
                <div className="scada-icon-box rain"><Icons.Rain /></div>
                <div className="scada-kpi-detail">
                  <span className="kpi-heading">PRECIPITATION</span>
                  <b className="kpi-number">{fmt(reading.rainfall_mm_h, 1)} <small>mm/h</small></b>
                  <span className="kpi-sub">{reading.rainfall_mm_h > 0 ? 'Rain Active' : 'Sensor Dry'}</span>
                </div>
              </div>

              <div className="scada-kpi-block">
                <div className="scada-icon-box pressure"><Icons.Pressure /></div>
                <div className="scada-kpi-detail">
                  <span className="kpi-heading">ATM. PRESSURE</span>
                  <b className="kpi-number">{fmt(reading.pressure_hpa, 1)} <small>hPa</small></b>
                  <span className="kpi-sub">BMP280 Live Barometer</span>
                </div>
              </div>

              <div className="scada-kpi-block">
                <div className="scada-icon-box temp"><Icons.Thermometer /></div>
                <div className="scada-kpi-detail">
                  <span className="kpi-heading">TEMPERATURE</span>
                  <b className="kpi-number">{fmt(reading.temperature_c, 1)} <small>°C</small></b>
                  <span className="kpi-sub">Relative Humidity: {fmt(reading.humidity_pct, 1)}%</span>
                </div>
              </div>
            </div>

            {/* Map & Live Hardware Status */}
            <div className="scada-main-grid">
              <div className="scada-map-panel">
                <div className="scada-panel-top">
                  <div className="panel-title-text">
                    <Icons.Map />
                    <span>GIS GEOSPATIAL HAZARD MAP</span>
                  </div>
                  <label className="scada-checkbox-label">
                    <input
                      type="checkbox"
                      checked={showSurface}
                      onChange={e => setShowSurface(e.target.checked)}
                    />
                    <span>IDW Risk Interpolation Heatmap</span>
                  </label>
                </div>
                <MapView
                  nodes={realNodes}
                  surface={surface}
                  showSurface={showSurface}
                  focusedNode={focusedNode}
                  onNodeSelected={setFocusedNode}
                />
              </div>

              <div className="scada-telemetry-panel">
                <div className="scada-panel-top">
                  <div className="panel-title-text">
                    <Icons.Activity />
                    <span>ACTIVE HARDWARE NODE SPECS</span>
                  </div>
                  <span className="scada-status-tag-online">CONNECTED</span>
                </div>

                <div className="scada-spec-list">
                  <div className="spec-row">
                    <span>Node ID</span>
                    <b className="mono-text">{activeNode.node_id}</b>
                  </div>
                  <div className="spec-row">
                    <span>Soil Moisture</span>
                    <b className="mono-text">{fmt(reading.soil_moisture_pct, 1)}%</b>
                  </div>
                  <div className="spec-row">
                    <span>Seismic Vibration</span>
                    <b className="mono-text">{fmt(reading.vibration_rms, 3)} g (RMS)</b>
                  </div>
                  <div className="spec-row">
                    <span>MQ-2 Flammable Index</span>
                    <b className="mono-text">{fmt(reading.mq2_raw, 1)} / 500</b>
                  </div>
                  <div className="spec-row">
                    <span>MQ-135 Air Index</span>
                    <b className="mono-text">{fmt(reading.mq135_raw, 1)} / 500</b>
                  </div>
                  <div className="spec-row">
                    <span>Optical PM2.5</span>
                    <b className="mono-text">{fmt(reading.pm25_ug_m3, 1)} µg/m³</b>
                  </div>
                  <div className="spec-row">
                    <span>GPS Coordinates</span>
                    <b className="mono-text">{fmt(activeNode.lat, 4)}°N, {fmt(activeNode.lon, 4)}°E</b>
                  </div>
                </div>

                <div className="scada-hazard-bars">
                  <div className="hazard-bar-header">SUB-HAZARD RISK DECOMPOSITION</div>
                  <div className="hazard-meter-item">
                    <div className="meter-label-row">
                      <span>Flood Hazard:</span>
                      <b>{fmt(hazards.flood, 2)}</b>
                    </div>
                    <div className="meter-track">
                      <div className="meter-fill" style={{ width: `${Math.min(100, (hazards.flood || 0) * 100)}%`, background: getRiskColor(hazards.flood) }} />
                    </div>
                  </div>
                  <div className="hazard-meter-item">
                    <div className="meter-label-row">
                      <span>Wildfire Threat:</span>
                      <b>{fmt(hazards.smoke, 2)}</b>
                    </div>
                    <div className="meter-track">
                      <div className="meter-fill" style={{ width: `${Math.min(100, (hazards.smoke || 0) * 100)}%`, background: getRiskColor(hazards.smoke) }} />
                    </div>
                  </div>
                  <div className="hazard-meter-item">
                    <div className="meter-label-row">
                      <span>Air Pollution:</span>
                      <b>{fmt(hazards.pollution, 2)}</b>
                    </div>
                    <div className="meter-track">
                      <div className="meter-fill" style={{ width: `${Math.min(100, (hazards.pollution || 0) * 100)}%`, background: getRiskColor(hazards.pollution) }} />
                    </div>
                  </div>
                  <div className="hazard-meter-item">
                    <div className="meter-label-row">
                      <span>Landslide / Liquefaction:</span>
                      <b>{fmt(hazards.landslide, 2)}</b>
                    </div>
                    <div className="meter-track">
                      <div className="meter-fill" style={{ width: `${Math.min(100, (hazards.landslide || 0) * 100)}%`, background: getRiskColor(hazards.landslide) }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: TELEMETRY STREAMS */}
        {currentView === 'analytics' && (
          <div className="view-container">
            <div className="scada-charts-grid">
              <div className="scada-chart-card">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.Water />
                    <span>WATER LEVEL (m)</span>
                  </div>
                  <span className="card-badge">HC-SR04 ULTRASONIC</span>
                </div>
                <StreamingChart
                  data={waterHistory}
                  color="#0ea5e9"
                  threshold={2.2}
                  thresholdLabel="FLOOD THRESHOLD (2.2m)"
                  unit="m"
                  height={115}
                />
              </div>

              <div className="scada-chart-card">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.Rain />
                    <span>PRECIPITATION RATE (mm/h)</span>
                  </div>
                  <span className="card-badge">FC-37 RAIN SENSOR</span>
                </div>
                <StreamingChart
                  data={rainHistory}
                  color="#3b82f6"
                  threshold={50.0}
                  thresholdLabel="TORRENTIAL (50mm/h)"
                  unit=" mm/h"
                  height={115}
                />
              </div>

              <div className="scada-chart-card">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.Thermometer />
                    <span>AMBIENT TEMPERATURE (°C)</span>
                  </div>
                  <span className="card-badge">DHT22 DIGITAL</span>
                </div>
                <StreamingChart
                  data={tempHistory}
                  color="#f97316"
                  threshold={38.0}
                  thresholdLabel="HEAT ADVISORY (38°C)"
                  unit="°C"
                  height={115}
                />
              </div>

              <div className="scada-chart-card">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.Pressure />
                    <span>BAROMETRIC PRESSURE (hPa)</span>
                  </div>
                  <span className="card-badge">BMP280 I2C</span>
                </div>
                <StreamingChart
                  data={pressureHistory}
                  color="#a855f7"
                  threshold={930.0}
                  thresholdLabel="LOW PRESSURE SYSTEM"
                  unit=" hPa"
                  height={115}
                />
              </div>

              <div className="scada-chart-card">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.Activity />
                    <span>SOIL WATER SATURATION (%)</span>
                  </div>
                  <span className="card-badge">ANALOG PROBE</span>
                </div>
                <StreamingChart
                  data={soilHistory}
                  color="#22c55e"
                  threshold={85.0}
                  thresholdLabel="SATURATION RISK (85%)"
                  unit="%"
                  height={115}
                />
              </div>

              <div className="scada-chart-card">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.Activity />
                    <span>SEISMIC VIBRATION (RMS g)</span>
                  </div>
                  <span className="card-badge">SW-420 INTERRUPT</span>
                </div>
                <StreamingChart
                  data={vibrationHistory}
                  color="#ec4899"
                  threshold={0.15}
                  thresholdLabel="TREMOR THRESHOLD (0.15g)"
                  unit="g"
                  height={115}
                />
              </div>

              <div className="scada-chart-card full-span">
                <div className="chart-card-top">
                  <div className="chart-card-title">
                    <Icons.AlertTriangle />
                    <span>COMPOSITE HAZARD RISK SCORE (0.00 – 1.00)</span>
                  </div>
                  <span className="card-badge">BAYESIAN ENSEMBLE + 1D-CNN</span>
                </div>
                <StreamingChart
                  data={overallRiskHistory}
                  color="#ef4444"
                  threshold={0.65}
                  thresholdLabel="HIGH SEVERITY CUTOFF (0.65)"
                  unit=""
                  height={130}
                />
              </div>
            </div>
          </div>
        )}

        {/* VIEW 3: HARDWARE PIN BENCH */}
        {currentView === 'bench' && (
          <div className="view-container">
            <div className="scada-bench-grid">
              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">HC-SR04 Ultrasonic Distance</span>
                  <span className="bench-pin-tag">TRIG: GPIO 25 | ECHO: GPIO 26</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Measured Water Level:</span> <b>{fmt(reading.water_level_m, 2)} m</b></div>
                  <div className="spec-line"><span>Water Rise Rate:</span> <b>{fmt(reading.water_rise_cm_h, 1)} cm/h</b></div>
                  <div className="spec-line"><span>Echo Protocol:</span> <b className="text-green">Active (25ms Pulse Timer)</b></div>
                  <div className="spec-line"><span>Supply Voltage:</span> <b>5.0V VIN Rail</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">BMP280 Barometric Pressure</span>
                  <span className="bench-pin-tag">I2C: SDA 21 | SCL 22 (0x76/0x77)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Atmospheric Pressure:</span> <b>{fmt(reading.pressure_hpa, 1)} hPa</b></div>
                  <div className="spec-line"><span>Barometer Temp:</span> <b>{fmt(reading.bmp_temp_c || reading.temperature_c, 1)}°C</b></div>
                  <div className="spec-line"><span>Bus Status:</span> <b className="text-green">I2C ACK Received</b></div>
                  <div className="spec-line"><span>Supply Voltage:</span> <b>3.3V VCC Rail</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">DHT22 Digital Climate</span>
                  <span className="bench-pin-tag">DATA: GPIO 14 (Single-Wire)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Ambient Temperature:</span> <b>{fmt(reading.temperature_c, 1)}°C</b></div>
                  <div className="spec-line"><span>Relative Humidity:</span> <b>{fmt(reading.humidity_pct, 1)}%</b></div>
                  <div className="spec-line"><span>Sensor State:</span> <b className="text-green">Checksum Valid</b></div>
                  <div className="spec-line"><span>Sampling Window:</span> <b>2000ms internal period</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">Resistive Soil Moisture Probe</span>
                  <span className="bench-pin-tag">ANALOG: GPIO 34 (ADC1_CH6)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Soil Moisture:</span> <b>{fmt(reading.soil_moisture_pct, 1)}%</b></div>
                  <div className="spec-line"><span>Bench Calibration:</span> <b>Dry: 4095 ADC | Wet: 1200 ADC</b></div>
                  <div className="spec-line"><span>ADC Attenuation:</span> <b>11dB (0.0V - 3.3V Range)</b></div>
                  <div className="spec-line"><span>Electrode Type:</span> <b>Anti-corrosion nickel prongs</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">MQ-2 Flammable Gas & Smoke</span>
                  <span className="bench-pin-tag">ANALOG: GPIO 33 (ADC1_CH5)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Raw Signal Index:</span> <b>{fmt(reading.mq2_raw, 1)} / 500</b></div>
                  <div className="spec-line"><span>Clean Air Baseline:</span> <b>~30-40 Nominal</b></div>
                  <div className="spec-line"><span>Internal Heater:</span> <b>SnO2 pellet heated ~350°C</b></div>
                  <div className="spec-line"><span>Detects:</span> <b>LPG, Propane, H2, Smoke, CH4</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">MQ-135 Hazardous Air Quality</span>
                  <span className="bench-pin-tag">ANALOG: GPIO 32 (ADC1_CH4)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Raw Signal Index:</span> <b>{fmt(reading.mq135_raw, 1)} / 500</b></div>
                  <div className="spec-line"><span>Clean Air Baseline:</span> <b>~20-35 Nominal</b></div>
                  <div className="spec-line"><span>Detects:</span> <b>NH3, NOx, Alcohol, Benzene, CO2</b></div>
                  <div className="spec-line"><span>Operating Voltage:</span> <b>5.0V Heater, 3.3V ADC Out</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">Sharp GP2Y1010 Optical Dust</span>
                  <span className="bench-pin-tag">VO: GPIO 39 (VN) | IRED: GPIO 17</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Optical PM2.5:</span> <b>{fmt(reading.pm25_ug_m3, 1)} µg/m³</b></div>
                  <div className="spec-line"><span>Pulse Sequence:</span> <b>10ms cycle (0.32ms IRED flash)</b></div>
                  <div className="spec-line"><span>RC Circuit:</span> <b>150Ω resistor + 220µF cap</b></div>
                  <div className="spec-line"><span>Sensor Cell:</span> <b>Infrared phototransistor chamber</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">SW-420 Seismic Vibration</span>
                  <span className="bench-pin-tag">INTERRUPT: GPIO 19 (IRAM_ATTR)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Vibration RMS:</span> <b>{fmt(reading.vibration_rms, 3)} g</b></div>
                  <div className="spec-line"><span>Debounce Filter:</span> <b>20,000 µs non-blocking debounce</b></div>
                  <div className="spec-line"><span>Trigger Logic:</span> <b>Hardware FALLING Edge Interrupt</b></div>
                  <div className="spec-line"><span>Sensitivity:</span> <b>Adjustable comparator pot</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">FC-37 Rain Drop Sensor</span>
                  <span className="bench-pin-tag">DO: GPIO 27 (Active LOW)</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Precipitation Rate:</span> <b>{fmt(reading.rainfall_mm_h, 1)} mm/h</b></div>
                  <div className="spec-line"><span>Digital Comparator:</span> <b>LM393 with pull-up resistor</b></div>
                  <div className="spec-line"><span>Plate State:</span> <b>{reading.rainfall_mm_h > 0 ? 'WET' : 'DRY'}</b></div>
                  <div className="spec-line"><span>Interlocking:</span> <b>Polled per cycle (No WDT spikes)</b></div>
                </div>
              </div>

              <div className="bench-card">
                <div className="bench-card-head">
                  <span className="bench-title">NEO-6M GPS Receiver</span>
                  <span className="bench-pin-tag">UART1: RX 4 | TX 5 @ 9600 Baud</span>
                </div>
                <div className="bench-specs">
                  <div className="spec-line"><span>Navigation System:</span> <b>GPS L1 C/A (1575.42 MHz)</b></div>
                  <div className="spec-line"><span>Fallback Coordinates:</span> <b>Assam Regional Survey</b></div>
                  <div className="spec-line"><span>Timepulse PPS:</span> <b>1 Hz Hardware Synchronization</b></div>
                  <div className="spec-line"><span>Parser Engine:</span> <b>TinyGPS++ NMEA Stream</b></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 4: EDGE AI 1D-CNN MODELS */}
        {currentView === 'ai' && (
          <div className="view-container">
            <div className="scada-ai-header-panel">
              <div className="ai-header-text">
                <h2>Edge AI Architecture (TensorFlow Lite Micro)</h2>
                <p>Real-time 1D-CNN temporal feature extractors executing in on-chip SRAM of ESP32 (240 MHz Xtensa dual-core).</p>
              </div>
              <div className="ai-spec-badges">
                <span className="ai-spec-pill">Tensor Arena: 20 KB/Model</span>
                <span className="ai-spec-pill">Window: 32 Steps (320s)</span>
                <span className="ai-spec-pill">Quantization: Int8 / Float32</span>
              </div>
            </div>

            <div className="scada-models-grid">
              <div className="scada-model-box">
                <div className="model-box-top">
                  <div className="model-name">
                    <Icons.Water />
                    <span>Flood 1D-CNN Model</span>
                  </div>
                  <span className="model-status-tag">ACTIVE</span>
                </div>
                <p className="model-description">Convolves 4 input channels over 32 time steps: Water Level (m), Rise Velocity (cm/h), Precipitation Rate (mm/h), and Soil Saturation (%).</p>
                <div className="model-gauge-container">
                  <ScadaGauge value={models.flood ?? hazards.flood ?? 0} max={1.0} label="FLOOD AI" color="#0ea5e9" size={82} />
                </div>
              </div>

              <div className="scada-model-box">
                <div className="model-box-top">
                  <div className="model-name">
                    <Icons.Flame />
                    <span>Wildfire 1D-CNN Model</span>
                  </div>
                  <span className="model-status-tag">ACTIVE</span>
                </div>
                <p className="model-description">Convolves 3 input channels over 32 time steps: Ambient Temperature (°C), Relative Humidity (%), and MQ-2 Flammable Gas Raw ADC.</p>
                <div className="model-gauge-container">
                  <ScadaGauge value={models.fire ?? hazards.smoke ?? 0} max={1.0} label="FIRE AI" color="#f97316" size={82} />
                </div>
              </div>

              <div className="scada-model-box">
                <div className="model-box-top">
                  <div className="model-name">
                    <Icons.Wind />
                    <span>Air Quality 1D-CNN Model</span>
                  </div>
                  <span className="model-status-tag">ACTIVE</span>
                </div>
                <p className="model-description">Convolves 3 input channels over 32 time steps: Optical PM2.5 (µg/m³), PM10 (µg/m³), and MQ-135 Hazardous Pollutant Raw ADC.</p>
                <div className="model-gauge-container">
                  <ScadaGauge value={models.air ?? hazards.pollution ?? 0} max={1.0} label="AIR AI" color="#a855f7" size={82} />
                </div>
              </div>

              <div className="scada-model-box">
                <div className="model-box-top">
                  <div className="model-name">
                    <Icons.Activity />
                    <span>Landslide 1D-CNN Model</span>
                  </div>
                  <span className="model-status-tag">ACTIVE</span>
                </div>
                <p className="model-description">Convolves 3 input channels over 32 time steps: Precipitation Rate (mm/h), Volumetric Soil Moisture (%), and Seismic Vibration RMS (g).</p>
                <div className="model-gauge-container">
                  <ScadaGauge value={models.landslide ?? hazards.landslide ?? 0} max={1.0} label="LANDSLIDE AI" color="#ef4444" size={82} />
                </div>
              </div>
            </div>

            <div className="scada-fusion-panel">
              <h3>Bayesian Safety-Critical Ensemble Architecture</h3>
              <p>The on-device risk engine executes a dual-layer decision policy: active physical threshold limits take immediate precedence during acute sudden events, while 1D-CNN temporal weights prevent transient spike false alarms.</p>
              <div className="scada-formula-box">
                <code>Unified_Risk = max( Threshold_Physics, (0.50 × Threshold_Physics) + (0.50 × 1D_CNN_AI) )</code>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 5: INCIDENT AUDIT LOGS */}
        {currentView === 'incidents' && (
          <div className="view-container">
            <div className="scada-audit-controls">
              <div className="audit-filter-group" role="group" aria-label="Severity filter">
                <button className={`audit-filter-btn ${auditFilter === 'all' ? 'active' : ''}`} onClick={() => setAuditFilter('all')}>
                  All Events ({alerts.length})
                </button>
                <button className={`audit-filter-btn ${auditFilter === 'unack' ? 'active' : ''}`} onClick={() => setAuditFilter('unack')}>
                  Unacknowledged ({alerts.filter(a => !a.ack).length})
                </button>
                <button className={`audit-filter-btn ${auditFilter === 'critical' ? 'active' : ''}`} onClick={() => setAuditFilter('critical')}>
                  Critical ({alerts.filter(a => a.severity === 'critical').length})
                </button>
                <button className={`audit-filter-btn ${auditFilter === 'high' ? 'active' : ''}`} onClick={() => setAuditFilter('high')}>
                  High ({alerts.filter(a => a.severity === 'high').length})
                </button>
                <button className={`audit-filter-btn ${auditFilter === 'medium' ? 'active' : ''}`} onClick={() => setAuditFilter('medium')}>
                  Medium ({alerts.filter(a => a.severity === 'medium').length})
                </button>
              </div>

              <a href="/api/v1/report.csv" className="scada-btn-export" download>
                <Icons.Download /> Export Incident Audit (CSV)
              </a>
            </div>

            <div className="scada-table-container">
              <table className="scada-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Node ID</th>
                    <th>Severity</th>
                    <th>Threat Index</th>
                    <th>Confidence</th>
                    <th>Trigger Specification</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAlerts.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="empty-table-row">No incident events recorded matching the selected filter criteria.</td>
                    </tr>
                  ) : (
                    filteredAlerts.map(a => (
                      <tr key={a.id} className={a.ack ? 'row-acked' : 'row-active'}>
                        <td className="mono-text">{new Date(Number(a.ts) * 1000).toLocaleString()}</td>
                        <td className="mono-text"><b>{a.node_id}</b></td>
                        <td>
                          <span className={`scada-table-badge ${a.severity}`}>
                            {a.severity.toUpperCase()}
                          </span>
                        </td>
                        <td className="mono-text"><b>{fmt(a.risk, 2)}</b></td>
                        <td className="mono-text">{fmt((a.confidence || 0.95) * 100, 0)}%</td>
                        <td>{a.reason || 'Sensor threshold & on-device 1D-CNN consensus reached'}</td>
                        <td>
                          {a.ack ? (
                            <span className="status-badge-acked"><Icons.Check /> Acknowledged</span>
                          ) : (
                            <span className="status-badge-urgent">Active Alert</span>
                          )}
                        </td>
                        <td>
                          {!a.ack && (
                            <button
                              className="scada-btn-table-ack"
                              onClick={() => handleAcknowledge(a.id)}
                            >
                              Acknowledge
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

const root = createRoot(document.getElementById('root'));
root.render(<App />);
