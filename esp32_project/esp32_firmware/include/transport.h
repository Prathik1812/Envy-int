#pragma once
#include <Arduino.h>

// Primary transport: HTTPS/HTTP over Wi-Fi. Same reasoning as the Raspberry
// Pi build -- once connected, the OS/network stack handles the link, this
// code doesn't care whether it's Wi-Fi or (on an ESP32-S3/-C6 with a
// separate 5G module bridging over UART/USB) a cellular backhaul.
void wifi_begin();
bool wifi_connected();
bool http_send(const String& json_payload);
