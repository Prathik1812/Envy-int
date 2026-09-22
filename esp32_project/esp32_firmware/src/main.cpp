#include <Arduino.h>
#include <ArduinoJson.h>
#include <esp_task_wdt.h>
#include "config.h"
#include "sensors.h"
#include "risk_engine.h"
#include "inference.h"
#include "storage.h"
#include "transport.h"
#include "modem.h"
#include "gps.h"

// A field node with no local operator has no one to power-cycle it if a
// sensor driver or HTTP call hangs. The watchdog reboots automatically
// instead of leaving the node silently dead until someone visits it.
// Timeout is generous (60s) since one loop iteration includes a 1.5s GPS
// poll, sensor reads, 4 TFLite invokes, and an HTTP POST with an 8s timeout.
#define WATCHDOG_TIMEOUT_S 60

static unsigned long cycle_count = 0;

static String build_payload(const SensorReading& r, const RiskAssessment& risk, const SensorHealth& health, const GpsFix& fix) {
    JsonDocument doc;
    doc["reading"]["node_id"] = NODE_ID;
    doc["reading"]["latitude"] = fix.latitude;
    doc["reading"]["longitude"] = fix.longitude;
    doc["reading"]["gps_fix"] = fix.has_fix;
    doc["reading"]["gps_satellites"] = fix.satellites;
    doc["reading"]["timestamp"] = (uint32_t)(millis() / 1000);
    doc["reading"]["water_level_m"] = r.water_level_m;
    doc["reading"]["water_rise_cm_h"] = r.water_rise_cm_h;
    doc["reading"]["rainfall_mm_h"] = r.rainfall_mm_h;
    doc["reading"]["temperature_c"] = r.temperature_c;
    doc["reading"]["humidity_pct"] = r.humidity_pct;
    // PM2.5/PM10 (PMS5003) removed from this build's sensor set -- these
    // fields are always 0 now (kept only so the air-quality model still
    // gets a valid 3-input shape; see sensors.h/sensors.cpp).
    doc["reading"]["pm25_ug_m3"] = r.pm25_ug_m3;
    doc["reading"]["pm10_ug_m3"] = r.pm10_ug_m3;
    doc["reading"]["mq2_raw"] = r.mq2_raw;
    doc["reading"]["mq135_raw"] = r.mq135_raw;
    doc["reading"]["tds_ppm"] = r.tds_ppm;
    doc["reading"]["pressure_hpa"] = r.pressure_hpa;
    doc["reading"]["soil_moisture_pct"] = r.soil_moisture_pct;
    doc["reading"]["vibration_rms"] = r.vibration_rms;
    doc["risk"]["severity"] = risk.severity;
    doc["risk"]["overall_risk"] = risk.overall_risk;
    doc["risk"]["confidence"] = risk.confidence;
    doc["risk"]["model_used"] = risk.model_used;
    doc["risk"]["hazards"]["flood"] = risk.scores.flood;
    doc["risk"]["hazards"]["smoke"] = risk.scores.smoke;
    doc["risk"]["hazards"]["pollution"] = risk.scores.pollution;
    doc["risk"]["hazards"]["heat"] = risk.scores.heat;
    doc["risk"]["hazards"]["landslide"] = risk.scores.landslide;
    doc["risk"]["hazards"]["industrial"] = risk.scores.industrial;
    doc["sensor_health"]["working"] = health.working;
    doc["sensor_health"]["note"] = health.note;
    String out; serializeJson(doc, out);
    return out;
}

#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

void setup() {
    setCpuFrequencyMhz(80); // Drop CPU clock from 240MHz to 80MHz to slash power consumption by ~60%
    WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0); // Disable brownout detector to handle power spikes from Wi-Fi/sensors
    Serial.begin(115200);
    delay(500);
    Serial.println("\n[boot] Environmental Intelligence Network -- ESP32 node");

#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
    esp_task_wdt_config_t twdt_config = {
        .timeout_ms = WATCHDOG_TIMEOUT_S * 1000,
        .idle_core_mask = (1 << portNUM_PROCESSORS) - 1,
        .trigger_panic = true
    };
    esp_task_wdt_init(&twdt_config);
#else
    esp_task_wdt_init(WATCHDOG_TIMEOUT_S, true); // true = panic (reboot) on timeout
#endif
    esp_task_wdt_add(NULL); // watch the loop task (Arduino's default task)

    sensors_begin();
    inference_begin();
    storage_begin();
    wifi_begin();
    modem_begin();
    gps_begin();
}

void loop() {
    esp_task_wdt_reset(); // pet the watchdog at the top of every cycle

    // Drain the GPS's continuous NMEA stream for a short window each cycle --
    // it sends sentences constantly, so reading it only once per 60s loop
    // would miss almost everything and the fix would never update.
    unsigned long gps_window_start = millis();
    while (millis() - gps_window_start < 800) { gps_poll(); delay(1); }
    GpsFix fix = gps_get_fix();
    if (!fix.has_fix) {
        if (fix.chars_processed == 0) {
            Serial.println("[gps] no fix yet -- 0 bytes received on GPIO 4 (check GPS TX -> ESP32 GPIO 4)");
        } else {
            Serial.printf("[gps] streaming NMEA (%lu bytes received, %d satellites visible) -- locking coordinates...\n",
                          fix.chars_processed, fix.satellites);
        }
    } else {
        Serial.printf("[gps] live 3D fix: Lat=%.6f, Lon=%.6f (%d satellites)\n",
                      fix.latitude, fix.longitude, fix.satellites);
    }

    esp_task_wdt_reset();
    SensorReading r = sensors_read();
    SensorHealth health = sensors_health_check(r);

    if (!health.working) {
        Serial.printf("[health] sensor warning: %s -- proceeding with fallback values\n", health.note);
    }

    inference_push_reading(r);
    ModelScores model_scores = inference_run_all();
    RiskAssessment risk = assess(r, model_scores);

    String payload = build_payload(r, risk, health, fix);
    storage_enqueue(payload);

    bool anomaly = strcmp(risk.severity, "medium") == 0 || strcmp(risk.severity, "high") == 0 || strcmp(risk.severity, "critical") == 0;
    if (anomaly) {
        char text[160];
        snprintf(text, sizeof(text), "%s %s | risk %.2f | water %.2fm | rain %.1fmm/h",
                 risk.severity, NODE_ID, risk.overall_risk, r.water_level_m, r.rainfall_mm_h);
        if (strcmp(risk.severity, "high") == 0 || strcmp(risk.severity, "critical") == 0) {
            modem_send_sms(String(text));
        }
    }

    // Primary path: Wi-Fi/HTTP. Try to flush the whole offline queue (including
    // this cycle's own payload, already enqueued above) every cycle.
    esp_task_wdt_reset(); // storage_flush can make several HTTP calls in a row
    storage_flush(http_send);

    // Periodic SMS-path self-check (~every 30 cycles), same reasoning as the
    // Raspberry Pi build: if SMS is the only nearby-people alert channel and
    // it's silently broken, that needs to show up in the local serial log.
    cycle_count++;
    if (MODEM_ENABLED && cycle_count % 30 == 0) {
        String note;
        bool ok = modem_health_check(note);
        if (!ok) Serial.printf("[sms-health] degraded: %s\n", note.c_str());
    }

    Serial.printf("\n--- [%s] Cycle #%lu ---\n", NODE_ID, cycle_count);
    Serial.printf("Sensors: Temp=%.1fC, Hum=%.1f%%, Press=%.1fhPa, Rain=%.1fmm/h, VibRMS=%.3f\n",
                  r.temperature_c, r.humidity_pct, r.pressure_hpa, r.rainfall_mm_h, r.vibration_rms);
    if (r.ultrasonic_dist_m > 0) {
        Serial.printf("Ultrasonic: Dist=%.2fm, WaterLevel=%.2fm (Rise=%.1fcm/h)\n",
                      r.ultrasonic_dist_m, r.water_level_m, r.water_rise_cm_h);
    } else {
        Serial.printf("Ultrasonic: NO ECHO (Trig=25, Echo=26), WaterLevel=%.2fm\n",
                      r.water_level_m);
    }
    Serial.printf("Air/Dust: PM2.5=%.1fug/m3 (Sharp Vo ADC:%d, ~%.2fV)\n",
                  r.pm25_ug_m3, r.sharp_vo_raw, (r.sharp_vo_raw / 4095.0f) * 3.3f);
    Serial.printf("Analog (Raw ADC): Soil=%.1f%% (ADC:%d), MQ2=%.1f (ADC:%d), MQ135=%.1f (ADC:%d)\n",
                  r.soil_moisture_pct, analogRead(PIN_SOIL_MOISTURE),
                  r.mq2_raw, analogRead(PIN_MQ2),
                  r.mq135_raw, analogRead(PIN_MQ135));
    Serial.printf("1D-CNN Scores: Flood=%.2f, Fire=%.2f, Air=%.2f, Landslide=%.2f\n",
                  model_scores.flood, model_scores.fire, model_scores.air, model_scores.landslide);
    Serial.printf("Assessment: Severity=%s, Risk=%.2f, Confidence=%.2f (%s)\n",
                  risk.severity, risk.overall_risk, risk.confidence, risk.model_used);
    Serial.printf("Status: WiFi=%s, QueuePending=%d\n-------------------------\n",
                  wifi_connected() ? "CONNECTED" : "DISCONNECTED", storage_pending_count());

    delay(SAMPLE_INTERVAL_MS);
}
