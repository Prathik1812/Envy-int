#pragma once
#include <Arduino.h>

struct SensorReading {
    float water_level_m = 0, water_rise_cm_h = 0, rainfall_mm_h = 0;
    float ultrasonic_dist_m = -1; // raw distance from HC-SR04 in meters
    float temperature_c = 0, humidity_pct = 0;
    float pm25_ug_m3 = 0, pm10_ug_m3 = 0;
    int sharp_vo_raw = 0; // raw ADC from Sharp GP2Y1010 Vo pin
    float mq2_raw = 0, mq135_raw = 0;
    float tds_ppm = 0;
    float pressure_hpa = 0; // BMP280
    float bmp_temp_c = 0;
    float soil_moisture_pct = 0, vibration_rms = 0;
    float battery_v = 0;
    bool dht_ok = false;
    bool bmp_ok = false;
};

struct SensorHealth {
    bool working = true;
    const char* note = "ok";
};

void sensors_begin();
SensorReading sensors_read();
SensorHealth sensors_health_check(const SensorReading& r);

// ISR-driven pulse counter (digital vibration switch)
void IRAM_ATTR vibration_pulse_isr();
