#pragma once
#include <Arduino.h>

struct GpsFix {
    float latitude;
    float longitude;
    bool has_fix;      // true only once the GPS module has an actual satellite fix
    uint8_t satellites; // 0 if unknown/no fix
    uint32_t chars_processed = 0;
};

void gps_begin();
// Feeds the NMEA parser from whatever bytes are available. Call this
// repeatedly for a short window each cycle (see main.cpp) -- GPS modules
// stream continuously, and if you only read once per 60s loop you will
// miss most sentences and may never get a fix. This function itself
// returns quickly; call it in a short loop, not once.
void gps_poll();
// Returns the last known fix, or the config.h fallback coordinates with
// has_fix=false if no satellite fix has ever been obtained.
GpsFix gps_get_fix();
