#pragma once
#include <Arduino.h>

// Offline event queue on LittleFS -- ESP32's equivalent of the Raspberry Pi
// build's SQLite queue (node/storage.py). No SQLite on bare ESP32/Arduino,
// so this uses a simple JSON-lines file instead: one JSON object per line,
// appended when offline, replayed and truncated once a send succeeds.
// LittleFS lives on the ESP32's own flash -- there is no SD card or USB
// pendrive slot on a plain ESP32 dev board the way there was on the Pi.
void storage_begin();
void storage_enqueue(const String& json_line);
// Attempts to send every queued line via the provided send function;
// removes only the lines that were successfully sent (kept file compaction
// simple and flash-wear conscious by rewriting the file, capped at
// QUEUE_MAX_LINES so a long outage can't fill the flash).
void storage_flush(bool (*send_fn)(const String&));
int storage_pending_count();
