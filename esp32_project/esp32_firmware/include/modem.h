#pragma once
#include <Arduino.h>

// Legacy 2G/4G GSM modem (SIM800A) -- OPTIONAL, SMS fallback only.
// Same framing as the Raspberry Pi build's node/modem.py: this is NOT the
// primary data transport (Wi-Fi/HTTP is), and SIM800A-class modules are
// 2G/GPRS only -- they cannot carry 5G data. Kept purely for AT+CMGS SMS
// to nearby residents/officials when MODEM_ENABLED is set.
void modem_begin();
bool modem_send_sms(const String& text);
// Returns true if signal + recipients look usable; logs the reason if not.
// Same purpose as CellularModem.health_check() in the Pi build -- this is
// the only channel that warns nearby people if no buzzer is used, so a
// silent failure here needs to be visible in the local log.
bool modem_health_check(String& note_out);
