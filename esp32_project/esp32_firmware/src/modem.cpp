#include "modem.h"
#include "config.h"
#include <HardwareSerial.h>

static HardwareSerial modemSerial(1);

static String send_at(const String& cmd, unsigned long wait_ms = 300) {
    while (modemSerial.available()) modemSerial.read(); // clear stale bytes
    modemSerial.println(cmd);
    unsigned long start = millis();
    String reply = "";
    while (millis() - start < wait_ms) { while (modemSerial.available()) reply += (char)modemSerial.read(); }
    return reply;
}

void modem_begin() {
    if (!MODEM_ENABLED) return;
    modemSerial.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
    send_at("AT");
    send_at("AT+CMGF=1"); // text mode SMS
}

bool modem_send_sms(const String& text) {
    if (!MODEM_ENABLED) { Serial.println("[modem] SMS disabled: " + text); return true; }
    if (SMS_RECIPIENTS_COUNT == 0) { Serial.println("[modem] SMS enabled but no recipients configured"); return false; }
    bool ok = true;
    for (int i = 0; i < SMS_RECIPIENTS_COUNT; i++) {
        send_at("AT+CMGF=1");
        modemSerial.print("AT+CMGS=\""); modemSerial.print(SMS_RECIPIENTS[i]); modemSerial.println("\"");
        delay(200);
        modemSerial.print(text); modemSerial.write(0x1A); // Ctrl+Z sends the message
        String reply = "";
        unsigned long start = millis();
        while (millis() - start < 5000) { while (modemSerial.available()) reply += (char)modemSerial.read(); }
        ok &= reply.indexOf("OK") >= 0;
    }
    return ok;
}

bool modem_health_check(String& note_out) {
    if (!MODEM_ENABLED) { note_out = "SMS disabled by config"; return true; }
    String reply = send_at("AT+CSQ", 1000);
    int idx = reply.indexOf("+CSQ:");
    int csq = -1;
    if (idx >= 0) csq = reply.substring(idx + 5).toInt();
    bool no_signal = (csq < 0 || csq == 99);
    bool no_recipients = (SMS_RECIPIENTS_COUNT == 0);
    if (no_signal) { note_out = "no cellular signal"; return false; }
    if (no_recipients) { note_out = "no recipients configured"; return false; }
    note_out = "ok"; return true;
}
