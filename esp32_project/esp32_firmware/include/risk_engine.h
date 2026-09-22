#pragma once
#include "sensors.h"

struct HazardScores {
    float flood, smoke, pollution, heat, landslide, industrial;
    float overall() const {
        float m = flood;
        if (smoke > m) m = smoke;
        if (pollution > m) m = pollution;
        if (heat > m) m = heat;
        if (landslide > m) m = landslide;
        if (industrial > m) m = industrial;
        return m;
    }
};

struct ModelScores {
    float flood = -1, fire = -1, air = -1, landslide = -1; // -1 = model not run this cycle
};

struct RiskAssessment {
    HazardScores scores;
    float overall_risk;
    float confidence;
    const char* severity;
    const char* model_used; // "thresholds" or "thresholds+cnn"
};

inline float clampf(float x) { return x < 0.0f ? 0.0f : (x > 1.0f ? 1.0f : x); }

// Direct C++ port of the Raspberry Pi build's node/risk_engine.py -- same
// thresholds, same logic, so behavior matches across both hardware targets.
inline HazardScores risk_from_thresholds(const SensorReading& v) {
    HazardScores s;
    float flood_a = clampf(v.water_level_m / 2.2f);
    float flood_b = clampf(v.water_rise_cm_h / 12.0f);
    float flood_c = clampf(v.rainfall_mm_h / 70.0f);
    s.flood = flood_a > flood_b ? (flood_a > flood_c ? flood_a : flood_c) : (flood_b > flood_c ? flood_b : flood_c);
    s.smoke = clampf((v.mq2_raw - 150.0f) / 350.0f);
    float pm25 = clampf(v.pm25_ug_m3 / 150.0f);
    float pm10 = clampf(v.pm10_ug_m3 / 250.0f);
    s.pollution = pm25 > pm10 ? pm25 : pm10;
    float heat_index = v.temperature_c + (v.humidity_pct > 40.0f ? (v.humidity_pct - 40.0f) * 0.1f : 0.0f);
    s.heat = clampf((heat_index - 35.0f) / 10.0f);
    
    // Landslide: requires soil saturation combined with rainfall or motion triggers
    float soil_sat = clampf(v.soil_moisture_pct / 100.0f);
    float rain_trig = clampf(v.rainfall_mm_h / 60.0f);
    float vib_trig = clampf(v.vibration_rms / 0.15f);
    s.landslide = clampf(soil_sat * 0.5f * (rain_trig * 0.6f + vib_trig * 0.4f) + vib_trig * 0.5f);

    float ind1 = clampf((v.mq135_raw - 180.0f) / 320.0f);
    s.industrial = ind1 > s.pollution * 0.5f ? ind1 : s.pollution * 0.5f;
    return s;
}

inline const char* severity_of(float score) {
    if (score >= 0.85f) return "critical";
    if (score >= 0.65f) return "high";
    if (score >= 0.40f) return "medium";
    if (score >= 0.20f) return "low";
    return "informational";
}

// model_scores: blends physical threshold rules with 1D-CNN AI predictions dynamically
inline RiskAssessment assess(const SensorReading& v, const ModelScores& model_scores) {
    HazardScores s = risk_from_thresholds(v);
    int models_used = 0;
    if (model_scores.flood >= 0) { s.flood = max(s.flood, 0.5f * s.flood + 0.5f * model_scores.flood); models_used++; }
    if (model_scores.fire >= 0) {
        s.smoke = max(s.smoke, 0.5f * s.smoke + 0.5f * model_scores.fire);
        s.heat = max(s.heat, 0.5f * s.heat + 0.5f * model_scores.fire);
        models_used++;
    }
    if (model_scores.air >= 0) {
        s.pollution = max(s.pollution, 0.5f * s.pollution + 0.5f * model_scores.air);
        s.industrial = max(s.industrial, 0.5f * s.industrial + 0.5f * model_scores.air);
        models_used++;
    }
    if (model_scores.landslide >= 0) { s.landslide = max(s.landslide, 0.5f * s.landslide + 0.5f * model_scores.landslide); models_used++; }

    RiskAssessment r;
    r.scores = s;
    r.overall_risk = s.overall();
    r.severity = severity_of(r.overall_risk);
    int reasons = 0;
    if (s.flood >= 0.65f) reasons++;
    if (s.smoke >= 0.65f) reasons++;
    if (s.pollution >= 0.65f) reasons++;
    if (s.heat >= 0.65f) reasons++;
    if (s.landslide >= 0.65f) reasons++;
    if (s.industrial >= 0.65f) reasons++;
    r.confidence = 0.55f + 0.08f * reasons + 0.1f * models_used;
    if (r.confidence > 0.99f) r.confidence = 0.99f;
    r.model_used = models_used > 0 ? "thresholds+cnn" : "thresholds";
    return r;
}
