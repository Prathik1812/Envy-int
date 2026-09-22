"""Self-contained synthetic training-data generator.

The original version of this file depended on `node.drivers.SensorSuite`/
`SimState` -- simulator code from a separate Raspberry Pi build that was
never included in this ESP32 project zip. Importing it raised
`ModuleNotFoundError: No module named 'node'`, so training could not run
at all.

This version is a standalone reimplementation: it generates per-cycle
sensor windows directly, using the SAME hazard thresholds the firmware's
`risk_engine.h` applies (see FEATURE_PROFILES below), so "hazard" here
means the same thing "hazard" means on-device. It is NOT a byte-for-byte
port of the original node/drivers.py simulator -- that code is gone -- so
if you need exact parity with the original Pi-era simulator, you'd need
to recover node/drivers.py from that separate project.

This is still synthetic data (no field data exists yet). Retrain and
re-validate on real sensor data before trusting model output in the
field, same as before this fix.
"""
import numpy as np

WINDOW = 32

# Feature order per hazard must match how esp32_firmware/src/inference.cpp's
# inference_push_reading() packs each hazard's feature array.
HAZARD_FEATURES = {
    "flood": ["water_level_m", "water_rise_cm_h", "rainfall_mm_h", "soil_moisture_pct"],
    "fire": ["temperature_c", "humidity_pct", "mq2_raw"],
    "air": ["pm25_ug_m3", "pm10_ug_m3", "mq135_raw"],
    "landslide": ["rainfall_mm_h", "soil_moisture_pct", "vibration_rms"],
}

# (normal_center, normal_std, hazard_target, hazard_std) per feature.
# normal_* describes calm-conditions noise; hazard_target is where the
# feature ramps toward after onset. Targets are chosen to sit clearly past
# the corresponding threshold in esp32_firmware/include/risk_engine.h, so a
# correctly-trained model's positive class lines up with what the firmware's
# own threshold layer would also flag as hazardous:
#   water_level_m > 2.2, water_rise_cm_h > 12, rainfall_mm_h > 70 (flood) / 90
#   (landslide), mq2_raw > 250, pm25_ug_m3 > 150, pm10_ug_m3 > 250,
#   mq135_raw > 180, vibration_rms > 0.12, heat_index (~temperature_c here) > 35
FEATURE_PROFILES = {
    "water_level_m":     (0.3,  0.05, 2.6,   0.15),
    "water_rise_cm_h":   (0.5,  0.3,  16.0,  2.0),
    "rainfall_mm_h":     (2.0,  1.5,  95.0,  8.0),
    "soil_moisture_pct": (35.0, 8.0,  92.0,  4.0),
    "temperature_c":     (29.0, 0.5,  42.0,  2.0),
    "humidity_pct":      (55.0, 5.0,  75.0,  5.0),
    "mq2_raw":           (60.0, 15.0, 320.0, 40.0),
    "pm25_ug_m3":        (35.0, 10.0, 180.0, 20.0),
    "pm10_ug_m3":        (55.0, 15.0, 300.0, 25.0),
    "mq135_raw":         (40.0, 10.0, 220.0, 30.0),
    "vibration_rms":     (0.01, 0.01, 0.18,  0.03),
}

def _one_window(feats, rng):
    """Simulate one WINDOW-cycle sample. With 45% probability the window
    contains a hazard onset at a random cycle within the first 6 steps;
    affected features then ramp from their normal profile toward the
    hazard profile over roughly 6 cycles. Label is 1 iff a hazard onset
    is present anywhere in the window."""
    is_hazard = rng.random() < 0.45
    onset_idx = int(rng.integers(0, 6)) if is_hazard else WINDOW  # WINDOW = "no onset"
    rows = np.zeros((WINDOW, len(feats)), dtype="float32")
    for fi, fname in enumerate(feats):
        n_c, n_s, h_t, h_s = FEATURE_PROFILES[fname]
        for t in range(WINDOW):
            if is_hazard and t >= onset_idx:
                progress = min(1.0, (t - onset_idx) / 6.0)
                center = n_c + (h_t - n_c) * progress
                spread = n_s + (h_s - n_s) * progress
            else:
                center, spread = n_c, n_s
            rows[t, fi] = rng.normal(center, spread)
    label = 1.0 if is_hazard else 0.0
    return rows, label

def make_dataset(hazard, n, seed):
    rng = np.random.default_rng(seed)
    feats = HAZARD_FEATURES[hazard]
    x = np.zeros((n, WINDOW, len(feats)), dtype="float32")
    y = np.zeros(n, dtype="float32")
    for i in range(n):
        rows, label = _one_window(feats, rng)
        x[i] = rows
        y[i] = label
    return x, y

def flood_data(n, seed=1): return make_dataset("flood", n, seed)
def fire_data(n, seed=2): return make_dataset("fire", n, seed)
def air_data(n, seed=3): return make_dataset("air", n, seed)
def landslide_data(n, seed=4): return make_dataset("landslide", n, seed)

GENERATORS = {"flood": flood_data, "fire": fire_data, "air": air_data, "landslide": landslide_data}
