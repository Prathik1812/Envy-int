#include "gps.h"
#include "config.h"
#include <TinyGPS++.h>

static HardwareSerial gpsSerial(1); // UART1

static TinyGPSPlus gps;
static bool ever_had_fix = false;
static float last_lat = GPS_FALLBACK_LAT;
static float last_lon = GPS_FALLBACK_LON;
static uint8_t last_sats = 0;

void gps_begin() {
#if !GPS_ENABLED
    return;
#endif
    gpsSerial.begin(GPS_BAUD, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
    Serial.println("[gps] waiting for satellite fix (this can take 30s-a few minutes outdoors, "
                    "longer or never indoors) -- readings use the config.h fallback coordinates until then");
}

void gps_poll() {
#if !GPS_ENABLED
    return;
#endif
    while (gpsSerial.available()) {
        gps.encode(gpsSerial.read());
    }
    if (gps.location.isValid() && gps.location.age() < 5000) {
        last_lat = gps.location.lat();
        last_lon = gps.location.lng();
        last_sats = gps.satellites.isValid() ? gps.satellites.value() : 0;
        if (!ever_had_fix) {
            ever_had_fix = true;
            Serial.printf("[gps] first fix acquired: %.6f, %.6f (%d satellites)\n", last_lat, last_lon, last_sats);
        }
    }
}

GpsFix gps_get_fix() {
    GpsFix f;
    f.latitude = last_lat;
    f.longitude = last_lon;
    f.has_fix = ever_had_fix;
    f.satellites = last_sats;
    f.chars_processed = gps.charsProcessed();
    return f;
}
