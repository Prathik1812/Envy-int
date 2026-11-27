#include "modem.h"
#include "config.h"
#include <HardwareSerial.h>

// ESP32 Hardware UART2 dedicated to SIM900A / SIM800:
// ESP32 GPIO 16 (RX2) <- SIM900A TXD / 3VT
// ESP32 GPIO 17 (TX2) -> SIM900A RXD / 3VR
// ESP32 GND           -> SIM900A GND
static HardwareSerial modemSerial(2);

static String send_at(const String& cmd, unsigned long wait_ms = 500) {
    while (modemSerial.available()) modemSerial.read(); // flush rx buffer
    modemSerial.println(cmd);
    unsigned long start = millis();
    String reply = "";
    while (millis() - start < wait_ms) {
        while (modemSerial.available()) {
            reply += (char)modemSerial.read();
        }
        delay(5);
    }
    return reply;
}

void modem_begin() {
    if (!MODEM_ENABLED) return;

    Serial.println("[modem] Initializing SIM900A GSM module on UART2 (RX=16, TX=17)...");
    Serial.println("[modem] Probing baud rates (9600 default, 115200, 19200)...");

    // SIM900A factory default is 9600 baud (sometimes 115200 or autobaud)
    const uint32_t bauds[] = {9600, 115200, 19200, 38400, 57600, 4800};
    bool locked = false;
    uint32_t matched_baud = 9600;

    for (int b = 0; b < 6; b++) {
        uint32_t rate = bauds[b];
        modemSerial.end();
        modemSerial.begin(rate, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
        delay(120);

        for (int retry = 0; retry < 4; retry++) {
            while (modemSerial.available()) modemSerial.read();
            modemSerial.println("AT");
            delay(150);
            String resp = "";
            while (modemSerial.available()) resp += (char)modemSerial.read();
            resp.trim();
            if (resp.indexOf("OK") >= 0 || resp.indexOf("AT") >= 0) {
                Serial.printf("[modem] SUCCESS! SIM900A detected and responding at %u baud! (Reply: %s)\n", rate, resp.c_str());
                locked = true;
                matched_baud = rate;
                break;
            }
        }
        if (locked) break;
    }

    if (!locked) {
        Serial.println("[modem] -------------------------------------------------------------");
        Serial.println("[modem] WARNING: No response from SIM900A at any baud rate!");
        Serial.println("[modem] Checklist for SIM900A:");
        Serial.println("[modem]   1. 12V 2A adapter plugged into DC barrel jack & power switch ON");
        Serial.println("[modem]   2. Press and hold PWRKEY / POWER button for 2 seconds");
        Serial.println("[modem]   3. ESP32 GPIO 16 (RX) -> SIM900A TXD (or 3VT)");
        Serial.println("[modem]   4. ESP32 GPIO 17 (TX) -> SIM900A RXD (or 3VR)");
        Serial.println("[modem]   5. ESP32 GND         -> SIM900A GND");
        Serial.println("[modem] -------------------------------------------------------------");
        modemSerial.end();
        modemSerial.begin(9600, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
    } else {
        send_at("ATE0", 300); // disable echo
        delay(50);

        String cpin = send_at("AT+CPIN?", 600);
        cpin.trim();
        Serial.println("[modem] SIM card status: " + cpin);

        String creg = send_at("AT+CREG?", 600);
        creg.trim();
        Serial.println("[modem] Network registration (CREG): " + creg);

        String csq = send_at("AT+CSQ", 600);
        csq.trim();
        Serial.println("[modem] Signal strength (CSQ): " + csq);

        // Set official Airtel Andhra Pradesh / Telangana SMS Service Center
        send_at("AT+CSCA=\"+919849087001\",145", 500);
        String csca = send_at("AT+CSCA?", 600);
        csca.trim();
        Serial.println("[modem] Active SMS Service Center (CSCA): " + csca);

        // On SIM900: 1 = Circuit Switched (CS domain only for SMS)
        send_at("AT+CIPSHUT", 500);
        send_at("AT+CGATT=0", 500);
        send_at("AT+CGSMS=1", 400); // 1 = Circuit Switched (CS)
        String cgsms = send_at("AT+CGSMS?", 500);
        cgsms.trim();
        Serial.println("[modem] CGSMS mode: " + cgsms);

        // Configure storage to SIM card and clear old promo SMS messages
        send_at("AT+CPMS=\"SM\",\"SM\",\"SM\"", 500);
        send_at("AT+CMGD=1,4", 1000); // Delete all old stored messages to prevent storage full
        String cpms = send_at("AT+CPMS?", 500);
        cpms.trim();
        Serial.println("[modem] SMS Storage (CPMS): " + cpms);

        send_at("AT+CMGF=1", 400); // Text mode for SMS
        send_at("AT+CSCS=\"GSM\"", 400);
        send_at("AT+CSMP=17,167,0,0", 400);
    }
}

bool modem_send_sms(const String& text) {
    if (!MODEM_ENABLED) {
        Serial.println("[modem] SMS disabled by config: " + text);
        return true;
    }
    if (SMS_RECIPIENTS_COUNT == 0) {
        Serial.println("[modem] SMS enabled but no recipients configured");
        return false;
    }

    bool all_ok = true;
    for (int i = 0; i < SMS_RECIPIENTS_COUNT; i++) {
        Serial.printf("[modem] Preparing emergency SMS for %s via SIM900A...\n", SMS_RECIPIENTS[i]);

        // Ensure Airtel SMSC, text mode, standard GSM SMS parameters, and CS domain
        send_at("AT+CSCA=\"+919849087001\",145", 300);
        send_at("AT+CGSMS=1", 300);
        send_at("AT+CMGF=1", 300);
        send_at("AT+CSCS=\"GSM\"", 300);
        send_at("AT+CSMP=17,167,0,0", 300);
        send_at("AT+CMEE=2", 300);

        while (modemSerial.available()) modemSerial.read(); // flush

        modemSerial.print("AT+CMGS=\"");
        modemSerial.print(SMS_RECIPIENTS[i]);
        modemSerial.println("\"");

        // Wait up to 3500ms for '>' prompt from SIM900A
        unsigned long prompt_start = millis();
        bool got_prompt = false;
        String prompt_buf = "";
        while (millis() - prompt_start < 3500) {
            while (modemSerial.available()) {
                char c = (char)modemSerial.read();
                prompt_buf += c;
                if (c == '>') {
                    got_prompt = true;
                    break;
                }
            }
            if (got_prompt) break;
            delay(10);
        }

        if (!got_prompt) {
            Serial.printf("[modem] ERROR: SIM900A did not return '>' prompt. Response: '%s'\n", prompt_buf.c_str());
            String cpin = send_at("AT+CPIN?", 400); cpin.trim();
            String csq  = send_at("AT+CSQ", 400);   csq.trim();
            String creg = send_at("AT+CREG?", 400); creg.trim();
            Serial.printf("[modem] Diagnostic -> SIM: %s | Signal: %s | Tower: %s\n", cpin.c_str(), csq.c_str(), creg.c_str());
            all_ok = false;
            continue;
        }

        delay(200); // Pause briefly after receiving '>' prompt before transmitting body
        modemSerial.print(text);
        delay(200);
        modemSerial.write((uint8_t)0x1A); // Send Ctrl+Z
        modemSerial.flush();              // Force TX FIFO to drain immediately over wire!

        // Wait up to 20 seconds for network submission response (+CMGS: <mr> and OK)
        unsigned long send_start = millis();
        String send_reply = "";
        while (millis() - send_start < 20000) {
            while (modemSerial.available()) {
                send_reply += (char)modemSerial.read();
            }
            if (send_reply.indexOf("+CMGS:") >= 0 || send_reply.indexOf("OK") >= 0 || send_reply.indexOf("ERROR") >= 0) {
                delay(300);
                while (modemSerial.available()) send_reply += (char)modemSerial.read();
                break;
            }
            delay(50);
        }

        send_reply.trim();
        if (send_reply.length() == 0) {
            send_reply = "[timed out - no response from network]";
        }
        Serial.printf("[modem] Send response: %s\n", send_reply.c_str());

        if (send_reply.indexOf("OK") >= 0 || send_reply.indexOf("+CMGS:") >= 0) {
            Serial.printf("[modem] SUCCESS: SMS delivered to network for %s!\n", SMS_RECIPIENTS[i]);
        } else {
            Serial.printf("[modem] FAILED to send SMS to %s\n", SMS_RECIPIENTS[i]);
            all_ok = false;
        }
    }
    return all_ok;
}

bool modem_health_check(String& note_out) {
    if (!MODEM_ENABLED) {
        note_out = "SMS disabled by config";
        return true;
    }
    String reply = send_at("AT+CSQ", 1000);
    int idx = reply.indexOf("+CSQ:");
    int csq = -1;
    if (idx >= 0) csq = reply.substring(idx + 5).toInt();
    bool no_signal = (csq < 0 || csq == 99);
    bool no_recipients = (SMS_RECIPIENTS_COUNT == 0);
    if (no_signal) {
        note_out = "no cellular signal";
        return false;
    }
    if (no_recipients) {
        note_out = "no recipients configured";
        return false;
    }
    note_out = "ok (CSQ=" + String(csq) + ")";
    return true;
}
