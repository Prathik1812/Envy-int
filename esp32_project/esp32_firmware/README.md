# Environmental Intelligence Network -- ESP32 firmware

This replaces the Raspberry Pi node (Python, Linux) with ESP32 firmware
(C++, Arduino framework, no OS) after the Pi hardware wasn't available. The
**dashboard backend and frontend are unchanged** -- the JSON payload this
firmware sends matches the same schema the Pi build sent, so the existing
FastAPI backend needs no changes at all.

## Honest status: this has NOT been compiled in this sandbox

Every Python/TensorFlow piece in this project (model training, the risk
engine, the dashboard) was actually run and tested end-to-end. This C++
firmware could not be: PlatformIO needs to download the ESP32 toolchain and
libraries from `api.registry.platformio.org`, which this sandbox's network
allowlist blocks. The code was written carefully and cross-checked for
consistent function signatures and includes (see the manual check below),
but **you need to run `pio run` yourself and fix whatever the compiler
finds** -- treat this as a strong first draft, not verified-working code,
unlike the Pi build's Python components.

Specific things likely to need adjustment on your first real build:
1. **`TensorFlowLite_ESP32` library API** -- TFLite Micro's C++ API has
   changed across versions (`tflite::AllOpsResolver` vs
   `tflite::MicroMutableOpResolver`, error reporter API, etc.). If
   `pio run` complains about missing symbols in `src/inference.cpp`, check
   the exact library version installed against its current examples.
2. **Tensor arena size** (`ARENA_SIZE` in `src/inference.cpp`) -- set to a
   generous 20KB per model as a starting point. The serial log prints
   `arena_used_bytes()` after each model loads; shrink or grow based on the
   real number, don't leave the guess unchecked.
3. **Flash partition scheme** (`platformio.ini`) -- left at PlatformIO's
   default rather than assuming your board's flash size; confirm your
   board's actual flash size before picking a partition table.
4. **ESP32 ADC channel conflicts** -- ADC2 pins conflict with Wi-Fi on
   plain ESP32; all analog sensors here are wired to ADC1 pins
   (`config.h`) intentionally. If you move any of them, keep them on ADC1.

## What changed vs. the Raspberry Pi build, and why

| Area | Raspberry Pi build | ESP32 build | Why |
|---|---|---|---|
| Language/runtime | Python on Linux | C++ (Arduino framework), no OS | ESP32 has no Linux |
| CNN inference | `tflite-runtime` (Python) | TensorFlow Lite Micro (C++) | No Python interpreter on a microcontroller |
| Models themselves | Same 4 `.tflite` files | Same 4 `.tflite` files, converted to C arrays | Training is unchanged -- `scripts/convert_models.py` just repackages what `ml/train_models.py` already produced |
| Offline queue | SQLite (SD card or USB pendrive) | JSON-lines file on LittleFS (onboard flash) | No SQLite library for bare-metal ESP32; plain ESP32 has no USB host port for a pendrive at all |
| Analog sensors | ADS1115 16-bit external ADC | ESP32's built-in 12-bit ADC (ADC1 only) | ESP32 has its own ADC, no need for an external one -- but the raw-count ranges differ (12-bit vs 16-bit), so calibration constants in `config.h` are NOT the same numbers as the Pi build's `node/drivers.py` |
| Physical nearby-people alert | Optional GPIO buzzer/relay (`node/actions.py`) | Removed -- SMS only, per your last instruction | You asked for message-based alerts, not a buzzer |
| GPS | Fixed lat/long, entered once at install into `config/node.yaml` | Live GPS fix (TinyGPS++), falls back to a configured surveyed coordinate if no satellite fix yet | You mentioned a GPS module was available; a Pi has no natural UART conflict, ESP32 does -- see the UART note below |
| Camera snapshot on anomaly | Optional, via Picamera2 | Not included | Plain ESP32 has no camera interface; would need an ESP32-CAM variant, a different board |
| Primary transport | HTTPS over Wi-Fi/5G | HTTPS over Wi-Fi | Same principle; ESP32 does Wi-Fi natively, a 5G module would bridge over UART/USB on ESP32-S3/-C6 variants, not covered here since a plain ESP32 was requested |
| SMS fallback | SIM800A via `pyserial` | SIM800A via `HardwareSerial`, same AT commands | Same modem hardware, just called from C++ instead of Python |
| Parameter budget | Doc referenced 4M params | Actual trained size: ~577 params/model (~2.25KB) | Confirmed by `model.summary()` -- far under budget; the earlier concern about size/speed on ESP32 doesn't apply at this model size |

## GPS and the modem share a UART -- pick one

GPS runs on hardware UART1 (RX = GPIO4, TX = GPIO5). SMS/modem is disabled
in this build (`MODEM_ENABLED 0`, no modem pins assigned).

### Pin map (the only pins used)

| Sensor | Pin |
|---|---|
| MQ135 | GPIO32 |
| MQ2 | GPIO33 |
| Soil moisture | GPIO34 |
| TDS | GPIO35 |
| Rain (pulse, interrupt) | GPIO27 |
| Vibration (interrupt) | GPIO19 |
| BMP280 (I2C) | SDA GPIO21, SCL GPIO22 |
| DHT22 | GPIO14 |
| GPS | RX GPIO4, TX GPIO5 |

No water-level sensor is wired, so `water_level_m` and `water_rise_cm_h`
are sent as 0.

GPS itself takes 30 seconds to a few minutes to get a first fix outdoors
(longer, or never, indoors/under heavy cover) -- until then, readings use
the `GPS_FALLBACK_LAT`/`GPS_FALLBACK_LON` surveyed coordinates from
`config.h`, and the payload sent to the dashboard includes a `gps_fix:
false` flag so you can tell fallback coordinates from a real fix.

## Build and flash

```bash
pip install platformio
cd esp32_firmware
pio run                      # build
pio run --target upload      # flash (board connected via USB)
pio device monitor           # serial log at 115200 baud
```

Before building: edit `include/config.h` --
`WIFI_SSID`/`WIFI_PASSWORD`/`BACKEND_URL`/`BACKEND_API_KEY` at minimum. Wire
sensors per the pin map in `config.h` (same sensor models as the Pi build --
BME280, MQ-2, MQ-135, PMS5003, capacitive soil sensor, ultrasonic water
sensor, tipping-bucket rain gauge, vibration switch -- just different pins
and a different onboard ADC).

## Regenerating the model headers

If you retrain models using the Pi build's `ml/train_models.py` (unchanged,
still runs on a laptop), regenerate the ESP32 C headers with:

```bash
python3 scripts/convert_models.py --model-dir /path/to/environmental-intelligence-network/models --out-dir include/models
```
