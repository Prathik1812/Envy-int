#pragma once
#include "sensors.h"
#include "risk_engine.h"

// Ring buffer of recent raw readings, used to build the model's input window.
#define WINDOW_MAX 32

void inference_begin();
void inference_push_reading(const SensorReading& r);
// Returns -1 per field for any model that isn't ready yet (window not full,
// or that model failed to load) -- matches the Raspberry Pi build's
// "per-hazard graceful fallback" behavior in node/inference.py.
ModelScores inference_run_all();
