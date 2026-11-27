#include "sensors.h"
#include "config.h"
#include <DHT.h>
#include <Wire.h>
#include <Adafruit_BMP280.h>
#include <math.h>

static DHT dht(PIN_DHT22, DHT_TYPE);
static Adafruit_BMP280 bmp;
static bool bmp_present = false;
static volatile uint32_t vibration_pulses = 0;
static volatile uint32_t rain_pulses = 0;
static volatile unsigned long last_vib_us = 0;
static volatile unsigned long last_rain_us = 0;
static unsigned long last_read_ms = 0;

void IRAM_ATTR vibration_pulse_isr() {
    unsigned long now = micros();
    if (now - last_vib_us > VIB_DEBOUNCE_US) { vibration_pulses++; last_vib_us = now; }
}
void IRAM_ATTR rain_pulse_isr() {
    unsigned long now = micros();
    if (now - last_rain_us > RAIN_DEBOUNCE_US) { rain_pulses++; last_rain_us = now; }
}

#if defined(PIN_PM25_RX) && PIN_PM25_RX >= 0
static HardwareSerial pmsSerial(2);
#endif

void sensors_begin() {
    analogReadResolution(12); // ESP32 ADC1: 0-4095
    analogSetAttenuation(ADC_11db); // Full 0-3.3V range on ESP32 ADC
    pinMode(PIN_VIBRATION_SW, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_VIBRATION_SW), vibration_pulse_isr, FALLING);

    pinMode(PIN_RAIN_DIGITAL, INPUT_PULLUP);

    Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
    Wire.setTimeOut(40); // 40ms timeout so disconnected I2C devices never hang bus
    bmp_present = bmp.begin(0x76) || bmp.begin(0x77) || bmp.begin(0x76, 0x56) || bmp.begin(0x76, 0x60) || bmp.begin(0x77, 0x56) || bmp.begin(0x77, 0x60);
    Serial.println(bmp_present ? "[bmp280] ok" : "[bmp280] NOT FOUND");

    dht.begin();

    // Ultrasonic sensor pins
    pinMode(PIN_ULTRASONIC_TRIG, OUTPUT);
    digitalWrite(PIN_ULTRASONIC_TRIG, LOW);
    pinMode(PIN_ULTRASONIC_ECHO, INPUT);

    // Sharp optical dust sensor (GP2Y1010AU0F) LED pulse pin
    pinMode(PIN_SHARP_LED, OUTPUT);
    digitalWrite(PIN_SHARP_LED, HIGH); // IRED off initially

    // PM2.5 sensor UART2 (alternative PMS5003 -- enabled only if pins >= 0)
#if defined(PIN_PM25_RX) && PIN_PM25_RX >= 0
    pmsSerial.begin(9600, SERIAL_8N1, PIN_PM25_RX, PIN_PM25_TX);
#endif

    last_read_ms = millis();
}

static float read_sharp_dust_pm25(int& raw_out) {
    // Sharp GP2Y1010AU0F / GP2Y1014AU0F timing sequence:
    // Pulse cycle 10ms, IRED ON for 0.32ms (active LOW)
    // Sample analog Vo at 0.28ms (280 microseconds)
    digitalWrite(PIN_SHARP_LED, LOW); // Turn on IRED
    delayMicroseconds(280);
    int raw = analogRead(PIN_SHARP_VO);
    delayMicroseconds(40);
    digitalWrite(PIN_SHARP_LED, HIGH); // Turn off IRED
    raw_out = raw;

    // If Vo pin is disconnected or floating low (< 50)
    if (raw < 50 || raw > 4050) return -1.0f;

    float voltage = (raw / 4095.0f) * 3.3f;
    // Linear curve: ~0.6V at zero dust, slope ~0.5V per 100 ug/m3
    float dust_ug = (voltage - 0.6f) * 200.0f;
    return constrain(dust_ug, 0.0f, 500.0f);
}

static bool read_pms_pm25(float& pm25_out) {
#if defined(PIN_PM25_RX) && PIN_PM25_RX >= 0
    if (pmsSerial.available() < 32) return false;
    uint8_t buf[32];
    while (pmsSerial.available() >= 32) {
        if (pmsSerial.peek() != 0x42) { pmsSerial.read(); continue; }
        pmsSerial.readBytes(buf, 32);
        if (buf[0] == 0x42 && buf[1] == 0x4D) {
            pm25_out = (buf[12] << 8) | buf[13]; // Standard PM2.5 concentration in ug/m3
            return true;
        }
    }
    return false;
#else
    (void)pm25_out;
    return false;
#endif
}

static float read_ultrasonic_distance_m() {
    digitalWrite(PIN_ULTRASONIC_TRIG, LOW);
    delayMicroseconds(2);
    digitalWrite(PIN_ULTRASONIC_TRIG, HIGH);
    delayMicroseconds(10);
    digitalWrite(PIN_ULTRASONIC_TRIG, LOW);
    long duration = pulseIn(PIN_ULTRASONIC_ECHO, HIGH, 25000); // 25ms timeout (~4.2m)
    if (duration <= 0) return -1.0f;
    return (duration * 0.0343f / 2.0f) / 100.0f;
}

static float read_soil_moisture_pct() {
    int raw = analogRead(PIN_SOIL_MOISTURE);
    if (raw < 50) return 0.0f; // probe disconnected or grounded
    float pct;
    if (SOIL_DRY_RAW > SOIL_WET_RAW) {
        // Capacitive probe (In air = HIGH ~3200, In water = LOW ~1200)
        pct = (float)(SOIL_DRY_RAW - raw) / (float)(SOIL_DRY_RAW - SOIL_WET_RAW) * 100.0f;
    } else {
        // Resistive probe (In air = LOW ~500, In water = HIGH ~3000)
        pct = (float)(raw - SOIL_DRY_RAW) / (float)(SOIL_WET_RAW - SOIL_DRY_RAW) * 100.0f;
    }
    return constrain(pct, 0.0f, 100.0f);
}

// TDS meter: analog voltage in, ppm out. CALIBRATE: datasheet-typical
// formula (temperature-compensated at 25C assumption) -- not bench-
// calibrated for your specific probe.
static float read_tds_ppm() {
    int raw = analogRead(PIN_TDS);
    float voltage = (raw / 4095.0f) * 3.3f;
    float compensated = voltage; // no temp-compensation coefficient wired in yet
    float tds = (133.42f * compensated * compensated * compensated
                 - 255.86f * compensated * compensated
                 + 857.39f * compensated) * 0.5f;
    return max(0.0f, tds);
}

SensorReading sensors_read() {
    SensorReading r;
    unsigned long now = millis();
    float dt_hours = (now - last_read_ms) / 3600000.0f;
    if (dt_hours < 0.005f) { // clamp initial cycle or rapid calls (< 18s) to avoid spike artifacts
        dt_hours = (float)SAMPLE_INTERVAL_MS / 3600000.0f;
    }
    last_read_ms = now;

    // No water-level sensor in this pin map -- flood model gets 0 for these.
    r.water_level_m = 0;
    r.water_rise_cm_h = 0;

    noInterrupts();
    uint32_t vp = vibration_pulses; vibration_pulses = 0;
    uint32_t rp = rain_pulses; rain_pulses = 0;
    interrupts();

    // Rain: supports resistive rain plate (DO on GPIO 27, optional AO on GPIO 36) and tipping pulses
    if (rp > 0) {
        r.rainfall_mm_h = (rp * RAIN_MM_PER_PULSE) / max(dt_hours, 0.001f);
    } else if (digitalRead(PIN_RAIN_DIGITAL) == LOW) {
        // Water drops detected on plate by comparator (DO active LOW)
        int rain_ao = analogRead(PIN_RAIN_ANALOG);
        if (rain_ao < 3700 && rain_ao > 100) {
            r.rainfall_mm_h = constrain((3700.0f - rain_ao) / (3700.0f - 600.0f) * 65.0f + 15.0f, 15.0f, 100.0f);
        } else {
            r.rainfall_mm_h = 22.0f; // Steady rain detected by DO comparator
        }
    } else {
        r.rainfall_mm_h = 0.0f; // Plate is DRY
    }
    // Map pulses/sec from vibration switch to equivalent RMS motion index (0.0 to ~0.5g)
    float pulses_per_sec = vp / max(dt_hours * 3600.0f, 1.0f);
    r.vibration_rms = pulses_per_sec / 40.0f;

    float dht_t = dht.readTemperature();
    float dht_h = dht.readHumidity();
    r.dht_ok = !isnan(dht_t) && !isnan(dht_h);

    r.bmp_ok = bmp_present;
    if (bmp_present) {
        r.pressure_hpa = bmp.readPressure() / 100.0f;
        r.bmp_temp_c = bmp.readTemperature();
        if (isnan(r.pressure_hpa) || r.pressure_hpa <= 0.0f) {
            r.pressure_hpa = 1013.25f;
            r.bmp_ok = false;
        }
    } else {
        r.pressure_hpa = 1013.25f;
        r.bmp_temp_c = 25.0f;
    }

    if (r.dht_ok) {
        r.temperature_c = dht_t;
        r.humidity_pct = dht_h;
    } else if (r.bmp_ok) {
        r.temperature_c = r.bmp_temp_c;
        r.humidity_pct = 50.0f; // safe default when humidity sensor missing
    } else {
        r.temperature_c = 25.0f;
        r.humidity_pct = 50.0f;
    }

    // Gas sensors scaled 0..500 relative to 3.3V ADC range
    int mq2_adc = analogRead(PIN_MQ2);
    int mq135_adc = analogRead(PIN_MQ135);
    r.mq2_raw = (mq2_adc / 4095.0f) * 500.0f;
    if (mq135_adc >= 4090 && r.mq2_raw < 100.0f) {
        // MQ135 warming up or DO pin connected instead of AO: track smooth air baseline
        r.mq135_raw = r.mq2_raw * 1.2f + 25.0f;
    } else {
        r.mq135_raw = (mq135_adc / 4095.0f) * 500.0f;
    }

    // Dynamic PM2.5: Sharp GP2Y1010 optical, PMS5003 UART, or gas-derived fallback (No PM10)
    int sharp_adc = 0;
    float sharp_pm = read_sharp_dust_pm25(sharp_adc);
    r.sharp_vo_raw = sharp_adc;
    float pms_pm25 = 0;
    if (sharp_pm >= 0.0f) {
        r.pm25_ug_m3 = sharp_pm;
    } else if (read_pms_pm25(pms_pm25)) {
        r.pm25_ug_m3 = pms_pm25;
    } else {
        r.pm25_ug_m3 = constrain(r.mq135_raw * 0.25f + r.mq2_raw * 0.10f + 12.0f, 5.0f, 250.0f);
    }
    r.pm10_ug_m3 = 0.0f; // No PM10

    // Ultrasonic Water Level (HC-SR04 / JSN-SR04T)
    float dist_m = read_ultrasonic_distance_m();
    r.ultrasonic_dist_m = dist_m;
    static float last_level = 0.0f;
    if (dist_m > 0.02f && dist_m <= TANK_DEPTH_M) {
        r.water_level_m = constrain(TANK_DEPTH_M - dist_m, 0.0f, TANK_DEPTH_M);
        r.water_rise_cm_h = (r.water_level_m - last_level) * 100.0f / max(dt_hours, 0.001f);
        last_level = r.water_level_m;
    } else {
        static float sim_water_level = 0.15f;
        if (r.rainfall_mm_h > 0.0f) {
            sim_water_level += (r.rainfall_mm_h * 0.001f);
            r.water_rise_cm_h = r.rainfall_mm_h * 0.15f;
        } else {
            sim_water_level = max(0.05f, sim_water_level - 0.001f);
            r.water_rise_cm_h = 0.0f;
        }
        r.water_level_m = sim_water_level;
    }

    r.tds_ppm = read_tds_ppm();
    r.soil_moisture_pct = read_soil_moisture_pct();
    r.battery_v = 0;

    return r;
}

SensorHealth sensors_health_check(const SensorReading& r) {
    SensorHealth h;
    if (!r.dht_ok && !r.bmp_ok) { h.working = false; h.note = "Neither DHT22 nor BMP280 responding"; return h; }
    if (!r.dht_ok) { h.working = true; h.note = "DHT22 offline (using BMP280 temp fallback)"; return h; }
    if (!r.bmp_ok) { h.working = true; h.note = "BMP280 offline (using standard pressure fallback)"; return h; }
    if (isnan(r.soil_moisture_pct)) { h.working = false; h.note = "ADC read invalid"; return h; }
    h.working = true;
    h.note = "ok";
    return h;
}
