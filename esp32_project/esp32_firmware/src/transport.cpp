#include "transport.h"
#include "config.h"
#include <WiFi.h>
#include <HTTPClient.h>
#if BACKEND_USE_TLS
#include <WiFiClientSecure.h>
#endif

void wifi_begin() {
    if (strcmp(WIFI_SSID, "CHANGE_ME") == 0 || strlen(WIFI_SSID) == 0) {
        WiFi.mode(WIFI_OFF); // Shut down RF radio hardware to save ~120mA
        Serial.println("[wifi] running in offline mode (Wi-Fi radio turned OFF for power saving)");
        return;
    }
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.print("[wifi] connecting");
    unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
        delay(300); Serial.print(".");
    }
    Serial.println(WiFi.status() == WL_CONNECTED ? " connected" : " FAILED (will retry per-cycle)");
}

bool wifi_connected() { return WiFi.status() == WL_CONNECTED; }

static void wifi_reconnect_if_needed() {
    if (strcmp(WIFI_SSID, "CHANGE_ME") == 0 || strlen(WIFI_SSID) == 0) return;
    if (WiFi.status() != WL_CONNECTED) {
        WiFi.reconnect();
    }
}

bool http_send(const String& json_payload) {
    wifi_reconnect_if_needed();
    if (!wifi_connected()) return false;

    HTTPClient http;
    bool began;
#if BACKEND_USE_TLS
    static WiFiClientSecure client;
    client.setInsecure(); // see config.h BACKEND_USE_TLS comment: use setCACert() for real cert pinning
    began = http.begin(client, BACKEND_URL);
#else
    began = http.begin(BACKEND_URL);
#endif
    if (!began) { Serial.println("[http] begin() failed -- check BACKEND_URL"); return false; }

    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-api-key", BACKEND_API_KEY);
    http.setTimeout(8000);
    int code = http.POST(json_payload);
    if (code < 0) {
        // Negative codes are HTTPClient/transport-level errors (DNS, connect
        // refused, timeout), not HTTP status codes -- log distinctly so a
        // misconfigured BACKEND_URL doesn't look identical to "server said no".
        Serial.printf("[http] transport error: %s\n", http.errorToString(code).c_str());
    } else if (code < 200 || code >= 300) {
        Serial.printf("[http] backend rejected payload: HTTP %d\n", code);
    }
    http.end();
    return code >= 200 && code < 300;
}
