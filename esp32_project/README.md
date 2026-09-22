# Environmental Intelligence Network -- ESP32 edition

Multi-hazard early-warning IoT system: an ESP32 field node running four
on-device 1D-CNN models (flood, fire, air quality, landslide) alongside a
deterministic threshold safety layer, reporting to a cloud dashboard.

This project was ported from an earlier Raspberry Pi build to ESP32 (no Pi
hardware was available for the field deployment). The Pi-specific reference
docs and the Pi's own simulator code have been removed from this package --
this is the ESP32-only production tree.

## Structure

- `esp32_firmware/` -- the node firmware (C++, Arduino/PlatformIO). Read
  `esp32_firmware/README.md` first for what's board-specific and what still
  needs a real build/verification pass on your machine.
- `models/` -- the 4 trained hazard models (flood, fire, air, landslide) as
  `.tflite` + `*_scale.json`, already converted into
  `esp32_firmware/include/models/*.h` for the firmware to compile in.
- `ml/` -- model training pipeline (`train_models.py`, `data_synth.py`).
  Runs on a laptop with TensorFlow (`pip install -r ml/requirements-ml.txt`).
  `data_synth.py` is a self-contained synthetic-data generator built around
  the same hazard thresholds used in `esp32_firmware/include/risk_engine.h`
  -- it does not depend on any Raspberry Pi code. `esp32_firmware/scripts/
  convert_models.py` repackages the `.tflite` output into the C headers the
  firmware includes.
- `dashboard/` -- FastAPI backend + React/Leaflet frontend. Receives the
  node's telemetry JSON, stores it, and renders per-node risk on a map.
  See `dashboard/SUPABASE_SETUP.md` for the database side.

## Before field deployment

Read `PRODUCTION_HARDENING.md` for what's been fixed and, importantly, what
still needs a human (sensor calibration, real-data model validation, OTA,
physical security) before this goes into unattended outdoor service.
