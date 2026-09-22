"""
Environmental Intelligence Network - Node Simulator
Sends realistic multi-hazard telemetry from 3 simulated nodes in Assam (Guwahati, Brahmaputra basin, Dispur)
to the FastAPI backend to demonstrate real-time mapping, alerts, and risk surfaces.
"""

import math
import random
import time
import requests

BACKEND_URL = "http://127.0.0.1:8000/api/v1/telemetry"
API_KEY = "ein_secret_key_2026"

NODES = [
    {
        "node_id": "ASSAM-001",
        "lat": 26.1445,
        "lon": 91.7362,
        "name": "Guwahati Riverbank",
        "baseline_water": 1.2,
        "hazard_type": "flood"
    },
    {
        "node_id": "ASSAM-002",
        "lat": 26.1850,
        "lon": 91.7820,
        "name": "Kamrup Forest Foothills",
        "baseline_water": 0.3,
        "hazard_type": "landslide"
    },
    {
        "node_id": "ASSAM-003",
        "lat": 26.1158,
        "lon": 91.7086,
        "name": "Dispur Urban Outskirts",
        "baseline_water": 0.2,
        "hazard_type": "nominal"
    }
]

def generate_telemetry(node, step):
    t = time.time()
    hazard = node["hazard_type"]

    if hazard == "flood":
        # Simulate rising flood wave
        water_level = round(node["baseline_water"] + 0.8 * math.sin(step * 0.15) + random.uniform(0.0, 0.1), 2)
        rainfall = round(max(0.0, 35.0 + 15.0 * math.sin(step * 0.2) + random.uniform(-5, 5)), 1)
        soil = round(min(100.0, 85.0 + 10.0 * math.sin(step * 0.1)), 1)
        temp = round(27.0 + random.uniform(-1, 1), 1)
        hum = round(min(98.0, 88.0 + random.uniform(-3, 3)), 1)
        pm25 = round(random.uniform(15.0, 35.0), 1)
        overall_risk = round(min(0.98, max(0.2, 0.4 + (water_level / 2.5) * 0.5)), 2)
        severity = "critical" if overall_risk >= 0.8 else "high" if overall_risk >= 0.6 else "medium"
        reasons = [f"River water level at {water_level:.2f}m", f"Rainfall rate {rainfall:.1f}mm/h"]
        hazards = {"flood": overall_risk, "landslide": round(overall_risk * 0.7, 2)}

    elif hazard == "landslide":
        # High slope saturation
        water_level = round(node["baseline_water"] + random.uniform(-0.05, 0.05), 2)
        rainfall = round(max(0.0, 20.0 + random.uniform(-4, 6)), 1)
        soil = round(min(100.0, 92.0 + random.uniform(-2, 5)), 1)
        temp = round(25.5 + random.uniform(-1, 1), 1)
        hum = round(84.0 + random.uniform(-4, 4), 1)
        pm25 = round(random.uniform(20.0, 40.0), 1)
        overall_risk = round(0.68 + 0.15 * math.sin(step * 0.1), 2)
        severity = "high" if overall_risk >= 0.65 else "medium"
        reasons = [f"Hillside soil saturation at {soil:.0f}%", "Vibration pulse detected"]
        hazards = {"landslide": overall_risk, "flood": 0.25}

    else:
        # Nominal urban baseline
        water_level = round(node["baseline_water"] + random.uniform(-0.02, 0.02), 2)
        rainfall = round(max(0.0, random.uniform(0.0, 2.0)), 1)
        soil = round(45.0 + random.uniform(-5, 5), 1)
        temp = round(29.0 + random.uniform(-1, 1), 1)
        hum = round(62.0 + random.uniform(-5, 5), 1)
        pm25 = round(random.uniform(30.0, 65.0), 1)
        overall_risk = round(0.15 + random.uniform(0.0, 0.08), 2)
        severity = "low"
        reasons = ["Sensors operating within normal environmental thresholds"]
        hazards = {"flood": 0.1, "smoke": 0.08, "pollution": 0.15}

    packet = {
        "reading": {
            "node_id": node["node_id"],
            "timestamp": str(int(t)),
            "latitude": node["lat"],
            "longitude": node["lon"],
            "water_level_m": water_level,
            "rainfall_mm_h": rainfall,
            "temperature_c": temp,
            "humidity_pct": hum,
            "pm25_ug_m3": pm25,
            "pm10_ug_m3": 0.0,
            "soil_moisture_pct": soil,
            "battery_v": round(4.05 + random.uniform(-0.05, 0.05), 2),
        },
        "risk": {
            "severity": severity,
            "overall_risk": overall_risk,
            "confidence": 0.95,
            "hazards": hazards,
            "reasons": reasons
        }
    }
    return packet

def main():
    print(f"Starting Environmental Intelligence Network node simulator -> {BACKEND_URL}")
    step = 0
    while True:
        for node in NODES:
            pkt = generate_telemetry(node, step)
            try:
                res = requests.post(
                    BACKEND_URL,
                    json=pkt,
                    headers={"x-api-key": API_KEY, "Content-Type": "application/json"},
                    timeout=5
                )
                print(f"[{node['node_id']}] Status: {res.status_code} | Severity: {pkt['risk']['severity']} | Risk: {pkt['risk']['overall_risk']}")
            except Exception as e:
                print(f"[{node['node_id']}] Error: {e}")
        step += 1
        time.sleep(5)

if __name__ == "__main__":
    main()
