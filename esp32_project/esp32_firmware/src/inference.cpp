#include "inference.h"
#include <cmath>
#include <TensorFlowLite_ESP32.h>
#include "tensorflow/lite/micro/all_ops_resolver.h"
#include "tensorflow/lite/micro/micro_error_reporter.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/schema/schema_generated.h"
#include "models/flood_model.h"
#include "models/fire_model.h"
#include "models/air_model.h"
#include "models/landslide_model.h"

// Tensor arena per model. This is a generous starting size for a model this
// small (2 tiny Conv1D layers, 8 filters) -- IMPORTANT: after your first real
// build, check the Serial log for "arena mismatch" / AllocateTensors()
// failures and shrink or grow this per model based on what actually gets
// used (interpreter.arena_used_bytes() prints the real figure). Do not
// assume 20KB is correct without checking your own build's log.
#define ARENA_SIZE (20 * 1024)

struct HazardModel {
    const unsigned char* model_data;
    const float* mean; const float* std;
    int window; int n_features;
    const tflite::Model* model = nullptr;
    tflite::MicroInterpreter* interpreter = nullptr;
    uint8_t* arena = nullptr;
    bool ready = false;
    float history[WINDOW_MAX][4]; // 4 = max n_features across all hazard models
    int history_count = 0;
};

static tflite::AllOpsResolver resolver;
static tflite::MicroErrorReporter micro_error_reporter;
static tflite::ErrorReporter* error_reporter = &micro_error_reporter;

static HazardModel flood_m, fire_m, air_m, landslide_m;

static void load_model(HazardModel& hm, const unsigned char* data, const float* mean, const float* std, int window, int n_features, const char* name) {
    hm.model_data = data; hm.mean = mean; hm.std = std; hm.window = window; hm.n_features = n_features;
    hm.model = tflite::GetModel(data);
    if (hm.model->version() != TFLITE_SCHEMA_VERSION) {
        Serial.printf("[%s] schema version mismatch -- model disabled\n", name);
        return;
    }
    hm.arena = (uint8_t*)malloc(ARENA_SIZE);
    if (!hm.arena) { Serial.printf("[%s] failed to allocate tensor arena -- model disabled\n", name); return; }
    tflite::MicroInterpreter* interp = new tflite::MicroInterpreter(hm.model, resolver, hm.arena, ARENA_SIZE, error_reporter);
    hm.interpreter = interp;
    if (hm.interpreter->AllocateTensors() != kTfLiteOk) {
        Serial.printf("[%s] AllocateTensors failed -- try increasing ARENA_SIZE (used %d of %d bytes)\n", name, (int)hm.interpreter->arena_used_bytes(), ARENA_SIZE);
        free(hm.arena); hm.arena = nullptr; return;
    }

    hm.ready = true;
    Serial.printf("[%s] model loaded, arena used: %d/%d bytes\n", name, (int)hm.interpreter->arena_used_bytes(), ARENA_SIZE);
}

void inference_begin() {
    load_model(flood_m, flood_tflite, flood_mean, flood_std, flood_window, flood_n_features, "flood");
    load_model(fire_m, fire_tflite, fire_mean, fire_std, fire_window, fire_n_features, "fire");
    load_model(air_m, air_tflite, air_mean, air_std, air_window, air_n_features, "air");
    load_model(landslide_m, landslide_tflite, landslide_mean, landslide_std, landslide_window, landslide_n_features, "landslide");
}

static void push_into(HazardModel& hm, const float* features) {
    if (hm.history_count == 0) {
        // Pre-fill history buffer with initial cycle reading so ML inference
        // starts producing valid predictions right away without waiting 32 cycles.
        for (int w = 0; w < hm.window; w++) {
            memcpy(hm.history[w], features, sizeof(float) * hm.n_features);
        }
        hm.history_count = hm.window;
    } else {
        // shift left by one, append at the end (small window=32, cost is negligible)
        for (int i = 1; i < hm.window; i++) memcpy(hm.history[i-1], hm.history[i], sizeof(float) * hm.n_features);
        memcpy(hm.history[hm.window - 1], features, sizeof(float) * hm.n_features);
    }
}

void inference_push_reading(const SensorReading& r) {
    float flood_f[4] = { r.water_level_m, r.water_rise_cm_h, r.rainfall_mm_h, r.soil_moisture_pct };
    float fire_f[3] = { r.temperature_c, r.humidity_pct, r.mq2_raw };
    float air_f[3] = { r.pm25_ug_m3, r.pm10_ug_m3, r.mq135_raw };
    float landslide_f[3] = { r.rainfall_mm_h, r.soil_moisture_pct, r.vibration_rms };
    push_into(flood_m, flood_f);
    push_into(fire_m, fire_f);
    push_into(air_m, air_f);
    push_into(landslide_m, landslide_f);
}

static float run_one(HazardModel& hm) {
    if (!hm.ready || hm.history_count < hm.window) return -1.0f;
    TfLiteTensor* input = hm.interpreter->input(0);

    // Write into the input tensor according to its ACTUAL type, not an
    // assumption. Writing float32 into an int8 buffer (or vice versa)
    // silently overruns the tensor and corrupts adjacent arena memory.
    for (int t = 0; t < hm.window; t++) {
        for (int f = 0; f < hm.n_features; f++) {
            float normed = (hm.history[t][f] - hm.mean[f]) / hm.std[f];
            int idx = t * hm.n_features + f;
            if (input->type == kTfLiteInt8) {
                int32_t q = (int32_t)lroundf(normed / input->params.scale) + input->params.zero_point;
                if (q < -128) q = -128;
                if (q > 127) q = 127;
                input->data.int8[idx] = (int8_t)q;
            } else if (input->type == kTfLiteUInt8) {
                int32_t q = (int32_t)lroundf(normed / input->params.scale) + input->params.zero_point;
                if (q < 0) q = 0;
                if (q > 255) q = 255;
                input->data.uint8[idx] = (uint8_t)q;
            } else {
                input->data.f[idx] = normed;
            }
        }
    }

    if (hm.interpreter->Invoke() != kTfLiteOk) return -1.0f;

    TfLiteTensor* output = hm.interpreter->output(0);
    if (output->type == kTfLiteInt8) {
        return (output->data.int8[0] - output->params.zero_point) * output->params.scale;
    } else if (output->type == kTfLiteUInt8) {
        return (output->data.uint8[0] - output->params.zero_point) * output->params.scale;
    }
    return output->data.f[0];
}

ModelScores inference_run_all() {
    ModelScores s;
    s.flood = run_one(flood_m);
    s.fire = run_one(fire_m);
    s.air = run_one(air_m);
    s.landslide = run_one(landslide_m);
    return s;
}
