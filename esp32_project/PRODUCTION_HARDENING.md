# Production hardening pass -- what changed and why

## Fixed (code-level, verified)

**Model/firmware correctness**
- `ml/train_models.py`: disabled per-channel Conv quantization
  (`converter._experimental_disable_per_channel = True`). The old default
  produced `CONV_2D` v3 tensors that the ESP32's `TensorFlowLite_ESP32`
  Arduino port mis-parses, corrupting arena memory and crashing
  `REDUCE_MAX` with garbage zero-points once the 32-sample window filled.
  All four models were retrained and verified per-tensor quantized.
- `esp32_firmware/src/inference.cpp`: `run_one()` now checks each tensor's
  actual type (`kTfLiteInt8`/`kTfLiteUInt8`/`kTfLiteFloat32`) and
  quantizes/dequantizes accordingly, instead of assuming float32 and
  silently corrupting memory if a future model export changes I/O type.

**Backend security (dashboard/backend/app.py)**
- **Critical**: the old `auth()` accepted the literal string `"change-me"`
  as a valid API key *even when a real key was configured* -- a permanent
  backdoor. Now: the server refuses to authenticate requests at all if
  `BACKEND_API_KEY` isn't set to something other than `change-me`, and key
  comparison uses `hmac.compare_digest` (constant-time) instead of `==`.
- `/api/v1/alerts/{alert_id}/ack` had no authentication at all -- anyone
  could silence any alert. Now requires the same `x-api-key`.
- CORS was `allow_origins=['*']` with all methods/headers open. Now reads
  `ALLOWED_ORIGINS` from the environment (comma-separated), defaulting to
  localhost only for local dev.
- `/api/v1/telemetry` did raw `dict['key']` access on attacker/node-supplied
  JSON -- a malformed payload caused an unhandled 500. Now validates
  required fields and returns a proper 422 with the missing field name.

**Firmware secrets & resilience**
- `WIFI_SSID`/`WIFI_PASSWORD`/`BACKEND_API_KEY` moved out of `config.h`
  (which you'll commit) into `secrets.h` (gitignored). `secrets.h.example`
  is the committed template.
- Added a `.gitignore` (didn't exist before) covering `secrets.h`, `.env`,
  build output, and `node_modules`.
- Added an ESP32 task watchdog (60s) -- previously a hang in any sensor
  driver or a stuck HTTP call would leave a field node silently dead until
  someone physically visited it. Now it reboots itself.
- Added a `BACKEND_USE_TLS` option in `transport.cpp` using
  `WiFiClientSecure`. Off by default (matches original plaintext HTTP
  behavior); flip it on and see the comment in `config.h` for the
  certificate-pinning caveat (`setInsecure()` stops passive eavesdropping,
  not an on-path attacker with a fake cert -- use `setCACert()` for that).
- `http_send()` now logs *why* a send failed (DNS/timeout vs. HTTP status
  code) instead of collapsing every failure into a silent `false`.

## NOT done here -- still needs a human before real field deployment

This pass fixed concrete bugs and gaps I could verify in the code. It did
**not**, and can't from here, cover:

- **Sensor calibration.** `config.h` still has datasheet-typical constants
  (`SOIL_DRY_RAW`, `WATER_MOUNT_HEIGHT_M`, etc.) explicitly flagged in
  comments as uncalibrated. No amount of code review substitutes for
  bench-testing against your actual sensor units.
- **Model accuracy on real data.** All four models train to 100% validation
  accuracy on synthetic data (`ml/data_synth.py`, a self-contained generator
  built around `risk_engine.h`'s own thresholds -- it no longer depends on
  the Raspberry Pi build's simulator, which wasn't included in this package
  and made training fail outright) -- that's a sign the synthetic generator
  is learnable, not that the model works on real sensor readings. Needs real
  field data before you trust its output.
- **OTA update mechanism / fleet management.** None exists. Updating N
  deployed nodes currently means physically re-flashing each one.
- **Physical security / enclosure / IP rating** for outdoor deployment --
  outside code's scope entirely.
- **Load/soak testing** of the backend and dashboard under realistic
  multi-node, multi-week traffic.
- **Automated tests** for the new auth logic (`tests/` exists for
  `risk_engine`/`storage` in the sibling Pi project's structure but nothing
  here covers `app.py`'s endpoints) -- worth adding before you rely on this.
- **Secret rotation / provisioning process** for getting real
  `BACKEND_API_KEY`/Wi-Fi credentials onto each physical node securely at
  manufacture/deployment time, rather than editing `secrets.h` by hand.

Treat this as "the code no longer has the bugs I found," not "this is
audited and field-ready." A security or hardware review by someone who can
see the actual deployment environment is still warranted before this goes
into unattended outdoor service.
