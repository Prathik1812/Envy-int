#include "storage.h"
#include "config.h"
#include <LittleFS.h>

void storage_begin() {
    if (!LittleFS.begin(true)) { // true = format on first-run failure
        Serial.println("[storage] LittleFS mount failed even after format attempt");
    }
}

void storage_enqueue(const String& json_line) {
    File f = LittleFS.open(QUEUE_FILE, FILE_APPEND);
    if (!f) { Serial.println("[storage] failed to open queue file for append"); return; }
    f.println(json_line);
    f.close();

    // Cap file size by line count -- read/rewrite is simple and fine at this
    // scale (a handful of KB), avoids unbounded flash growth during a long
    // outage. Not the most flash-wear-optimal approach possible; acceptable
    // for a prototype's sample rate (one line per minute).
    File check = LittleFS.open(QUEUE_FILE, FILE_READ);
    int lines = 0;
    while (check.available()) { check.readStringUntil('\n'); lines++; }
    check.close();
    if (lines > QUEUE_MAX_LINES) {
        File src = LittleFS.open(QUEUE_FILE, FILE_READ);
        String kept = "";
        int skip = lines - QUEUE_MAX_LINES;
        int i = 0;
        while (src.available()) {
            String line = src.readStringUntil('\n');
            if (i++ >= skip) kept += line + "\n";
        }
        src.close();
        File out = LittleFS.open(QUEUE_FILE, FILE_WRITE);
        out.print(kept);
        out.close();
        Serial.printf("[storage] queue exceeded %d lines, dropped %d oldest entries\n", QUEUE_MAX_LINES, skip);
    }
}

int storage_pending_count() {
    File f = LittleFS.open(QUEUE_FILE, FILE_READ);
    if (!f) return 0;
    int lines = 0;
    while (f.available()) { f.readStringUntil('\n'); lines++; }
    f.close();
    return lines;
}

#include "transport.h"

void storage_flush(bool (*send_fn)(const String&)) {
    if (!wifi_connected()) return;
    File f = LittleFS.open(QUEUE_FILE, FILE_READ);
    if (!f) return;
    String remaining = "";
    bool any_failed = false;
    while (f.available()) {
        String line = f.readStringUntil('\n');
        if (line.length() == 0) continue;
        if (any_failed || !send_fn(line)) { // stop trying once one fails, preserve order
            any_failed = true;
            remaining += line + "\n";
        }
    }
    f.close();
    File out = LittleFS.open(QUEUE_FILE, FILE_WRITE);
    out.print(remaining);
    out.close();
}
