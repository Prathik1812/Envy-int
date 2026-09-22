# Setting up Supabase for this project

## 1. Create the project
Go to supabase.com, create a free account, create a new project. Pick a
region close to wherever you'll host the FastAPI backend (not close to the
ESP32 nodes -- the nodes talk to your backend, not to Supabase directly).

## 2. Get the connection string
In your Supabase project: **Settings -> Database -> Connection string ->
URI**. Use the **Transaction pooler** string (port 6543) -- Supabase's
direct connection (port 5432) has a low connection limit on the free tier,
and the pooler is built for exactly this kind of always-on backend.

It looks like:
```
postgresql://postgres.xxxxxxxx:[YOUR-PASSWORD]@aws-0-xx-xxxx-1.pooler.supabase.com:6543/postgres
```
Replace `[YOUR-PASSWORD]` with your database password (set when you created
the project, or reset it under Settings -> Database).

## 3. Configure the backend
```bash
cd dashboard
cp .env.example .env
# edit .env, paste the connection string into SUPABASE_DB_URL
# change BACKEND_API_KEY to something real, and use that same value in
# esp32_firmware/include/config.h's BACKEND_API_KEY
```

## 4. Install and run
```bash
cd dashboard/backend
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8000
```

On first startup, `init_schema()` creates the `telemetry` and `alerts`
tables automatically (`CREATE TABLE IF NOT EXISTS` -- safe to restart
repeatedly). You can verify they exist in Supabase's own dashboard under
**Table Editor** after the backend's first successful startup.

## 5. Point the ESP32 nodes and React frontend at it
- ESP32: set `BACKEND_URL` in `esp32_firmware/include/config.h` to
  `http://<your-backend-host>:8000/api/v1/telemetry` (use a real
  domain/IP the nodes can reach over Wi-Fi -- not `localhost`, that only
  works if the backend runs on the same machine as whatever you're testing
  with).
- React frontend (`dashboard/frontend`): no changes needed -- it talks to
  the same FastAPI endpoints as before; only the storage layer changed.

## What actually lives where
- **Supabase** stores the data (telemetry history, alerts) -- this is the
  "cloud" part of the PS's "Cloud and Edge Hybrid Architecture."
- **FastAPI backend** (`app.py`) still does the work: receiving posts from
  nodes, running the IDW risk-surface interpolation, computing summaries/
  trends/forecasts. It has to run somewhere with an internet connection --
  your laptop for testing, a small VPS or a service like Render/Railway
  for anything persistent.
- **Supabase does not replace the FastAPI backend.** React and the ESP32
  nodes still talk to your backend, not directly to Supabase, in this
  setup -- Supabase is only where the backend's data lives now instead of
  a local SQLite file.

## Tested
This code was verified end-to-end against a real local Postgres instance
(same SQL dialect Supabase uses) -- all endpoints (telemetry ingestion,
nodes, alerts, summary, risk-surface, trends, forecast, CSV export, alert
ack) confirmed working. It has NOT been tested against an actual Supabase
project specifically (no project was created for this), so also confirm
the connection string and pooler behavior once you have a real project --
cloud network latency and Supabase's specific pooler quirks aren't
something a local Postgres test can catch.
