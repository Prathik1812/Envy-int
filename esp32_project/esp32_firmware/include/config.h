#pragma once

// ---- Node identity ----
#define NODE_ID "ASSAM-001"
#define NODE_LAT 26.1445
#define NODE_LON 91.7362
#define SAMPLE_INTERVAL_MS 5000

// ---- Wi-Fi (primary transport) + backend credentials ----
// Real values live in secrets.h, which is NOT committed to version control
// (see .gitignore). This keeps WIFI_PASSWORD/BACKEND_API_KEY out of source
// history -- copy secrets.h.example to secrets.h and fill in real values
// before building.
#include "secrets.h"
#define BACKEND_URL "http://10.199.60.61:8000/api/v1/telemetry"
// Set to 1 once your backend is served over HTTPS (strongly recommended for
// production -- plaintext HTTP means BACKEND_API_KEY and all sensor/location
// data travel unencrypted on the Wi-Fi network). WiFiClientSecure's
// setInsecure() (used when this is 1) skips certificate validation, which is
// fine for a quick upgrade from plaintext HTTP but does NOT protect against
// an on-path attacker presenting a fake cert -- for real certificate
// pinning, load your backend's CA cert into WiFiClientSecure::setCACert()
// in transport.cpp instead.
#define BACKEND_USE_TLS 0

// ---- GPS (live coordinates instead of the fixed NODE_LAT/NODE_LON) ----
// GPS runs on hardware UART1 using the pins from the wired test rig.
// MODEM_ENABLED must stay 0 -- the modem's old pins (16/17) are no longer
// part of this pin map, so SMS is off in this build.
#define GPS_ENABLED 1
#define GPS_RX_PIN 4    // ESP32 RX  <- GPS TX
#define GPS_TX_PIN 5    // ESP32 TX  -> GPS RX
#define GPS_BAUD 9600
// If GPS has no fix yet (cold start, indoor), fall back to these surveyed
// coordinates rather than sending 0,0.
#define GPS_FALLBACK_LAT NODE_LAT
#define GPS_FALLBACK_LON NODE_LON

// ---- GSM modem (SIM800A) -- DISABLED, no pins assigned in this build ----
#define MODEM_ENABLED 1
#define MODEM_RX_PIN 16
#define MODEM_TX_PIN 17
static const char* SMS_RECIPIENTS[] = {
    "+919618740675",
    "+918309067825"
};
#define SMS_RECIPIENTS_COUNT 2

// ---- Sensor pins (the only pins used in this build) ----
// ADC1 only (ADC2 conflicts with Wi-Fi)
#define PIN_MQ135         32   // ADC1_CH4
#define PIN_MQ2           33   // ADC1_CH5
#define PIN_SOIL_MOISTURE 34   // ADC1_CH6 (input-only pin)
#define PIN_TDS           35   // ADC1_CH7 (input-only pin)
#define PIN_RAIN_DIGITAL  27   // Rain sensor DO pin (active LOW when rain detected)
#define PIN_RAIN_ANALOG   36   // Rain sensor AO pin (ADC1_CH0 / SENSOR_VP) for resistive intensity
#define PIN_VIBRATION_SW  19   // vibration switch (interrupt, debounced)
// I2C bus -- BMP280 (address 0x76 or 0x77)
#define PIN_I2C_SDA       21
#define PIN_I2C_SCL       22
// DHT22 temp/humidity, single-wire
#define PIN_DHT22         14
#define DHT_TYPE DHT22

// Ultrasonic water level sensor (HC-SR04 / JSN-SR04T)
#define PIN_ULTRASONIC_TRIG 25
#define PIN_ULTRASONIC_ECHO 26
#define TANK_DEPTH_M        3.0f   // Distance from sensor to empty bottom (m)

// PM2.5 sensor pins:
// 1) Sharp Optical Dust Sensor (GP2Y1010AU0F / GP2Y1014AU0F - with 150 ohm + 220 uF)
#define PIN_SHARP_LED        13     // ESP32 GPIO 17 (TX2) -> Sensor Pin 3 (LED pulse)
#define PIN_SHARP_VO         39     // ESP32 GPIO 39 (VN / ADC1_CH3) <- Sensor Pin 5 (Vo analog)
// 2) PMS5003 UART sensor (alternative -- disabled, GPIO 16/17 dedicated to SIM800 GSM modem)
#define PIN_PM25_RX          -1
#define PIN_PM25_TX          -1

// ---- Calibration constants (CALIBRATE before trusting -- same caveat as the
// Raspberry Pi build's node/drivers.py: these are datasheet-typical starting
// points, not bench-calibrated for your specific sensor units) ----
#define RAIN_MM_PER_PULSE 0.2f      // CALIBRATE against a real rain gauge
#define RAIN_DEBOUNCE_US 50000UL
#define VIB_DEBOUNCE_US  20000UL
#define SOIL_DRY_RAW 4095      // In dry air reads ~4095 ADC (0% moisture)
#define SOIL_WET_RAW 1200      // In water / wet soil drops to ~1200 ADC (100% moisture)

// ---- Offline queue (LittleFS, since ESP32 has no SD/pendrive by default) ----
#define QUEUE_FILE "/queue.jsonl"
#define QUEUE_MAX_LINES 500   // flash-wear conscious cap; oldest entries drop past this

// ---- LoRaWAN fallback (optional, only for confirmed zero-Wi-Fi/cellular nodes) ----
#define LORAWAN_ENABLED 0
