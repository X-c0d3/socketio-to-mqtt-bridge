<img src="web/public/icon.svg" alt="" width="96">

# SolarFlow

Charges a Tesla from spare solar power, and bridges home energy devices from Socket.IO to
Home Assistant over MQTT. The package and container are named `solarflow`.

## Setup

No configuration file is needed to start; the web page asks for everything.

With Docker Compose:

```sh
docker compose up -d --build
```

On your computer, with Node.js 26 or 22.22.2 and later 22.x (`npm start` sends no charging commands by default):

```sh
npm install
npm run build:web
npm start
```

Then open the page (port 3004 with Docker, otherwise 3080). On the first start it guides you through the
Socket.IO server and the MQTT broker, which are required, and through a password, TeslaMate, the
Wall Connector, the Tesla Fleet API, your home, and Telegram, which you can skip. Every field says what it is, and most connections can be tested there.

Change them later under **Settings > Connections** (Telegram: **General**, OSRM: **Places**); they apply at once, without a restart. They are kept in
`data/settings.json`, **including the passwords and keys**, so never commit or share that file. The page shows only whether a secret is set.
Charging control also needs `data/token.json` with your Tesla Fleet API tokens, and **Renew the Tesla token** turned on; otherwise it stops when the token expires. The device names
(`Huawei_SUN2000_10K_LC0`, `LVTOPSUN_BATTERY`, `PowerBackup`) are fixed in `src/index.ts` and must match those sent by your
Socket.IO server.

### Coming from a version that used `.env`

1. `data/settings.json` is no longer in git. Before `git pull`, copy it elsewhere, run `git checkout -- data/settings.json`, pull, and put your copy back.
2. With Docker Compose, create `docker-compose.override.yml` beside `docker-compose.yml`, so that the container sees `.env` once more:

   ```yaml
   services:
     solarflow:
       env_file: .env
   ```

3. Start the bridge. It copies the connections from the env file into `data/settings.json` once; from then on those values are ignored.
4. Check **Settings > Connections**, **General** (Telegram), and **Places** (OSRM). Then delete `docker-compose.override.yml` and `.env`, and run `docker compose up -d` again. Without Docker, remove the old values from `.env.local`.

`TESLA_TOKEN_REFRESH` is taken over the same way; if it was not set, renewal stays on for an upgrade from `.env`. If you enter the values by hand instead, turn on **Renew the Tesla token**.

An older version refuses a `settings.json` with connections and turns charging control off. To go back, remove `connections` from the file and restore `.env`.

## Web UI

The bridge serves a one-page dashboard (energy flow, charging, car, LVTOPSUN battery, Huawei inverter, 24-hour energy and battery level charts, settings, and live console logs) on port
3080 (3004 with Docker Compose). It opens without a login by default, so anyone on your network can use it,
including sending charging commands. Do not expose the port to the internet.

To require a login, set a password under **Settings > General**. Without one, anyone on your
network can also change the connections, and could so direct the stored MQTT password or Tesla token to their own server; the page itself never shows them. If you
forget it, remove `webPasswordHash` from `data/settings.json` and set a new one. `WEB_PORT` in `.env.local` changes the port; with Docker Compose, change `ports` in `docker-compose.yml`.

Without a password, open the page by IP address, `localhost`, or a local name such
as `raspberrypi.local`; other host names are refused. The chart history
is also kept in memory only and starts again after a restart. The last 1,000 log lines are kept in memory, with known secrets removed.
They are never written to disk or browser storage. Compose also turns off Docker's
log files, so `docker logs` is unavailable; if the UI does not start, run
`docker compose up` without `-d` to see the output.

The car card switches between a road map, a satellite map, and the car itself (lock, doors, windows, Sentry,
temperatures, charge); the browser remembers the choice. The car view has a button to wake the car, or to start or
stop charging, and two to move the trunk and to open the front trunk (not while driving, and only while the car is awake). Each press asks first, sends one Fleet API command to the real car, and counts toward
`maxDailyCommands`. Without a login, anyone on your network can use these buttons. Which door, window, or trunk
is open comes from TeslaMate's MQTT topics on the same broker ("TeslaMate topic" in the settings, default `teslamate/cars/1`;
the number is the car's id in TeslaMate). Without them the page knows only whether any door or window is open.

The MaxSky card reads `<topic prefix>/SOLAR_OF_THINGS/state` from the MQTT broker and is
hidden when nothing is published there. With it, "Solar" is the panels' own power; without
it, "Solar" is the inverter's PV input.

The electricity bill card shares its place with the console logs: opening the logs hides it. It shows the last
7 days or the last 6 bills (a bill starts on `billingDay` and is named after the month in which it ends): grid
import, the whole home's use, and what solar saved. Above them are the live power, voltage and current of the grid and
the home (current is calculated as power / voltage), and their power over the last 6, 12 or 24 hours (in memory only). Select a bar to see one day or bill. The amounts are estimates from the
inverter's lifetime counters and the rates in the settings (TOU or tiered; tiers fill up over the
billing period, so its later days can cost more per unit), not the utility's bill. Daily totals are kept in
`data/energy.json`, written every 10 minutes. They survive restarts, and use while the bridge was
off is added when it is back, spread evenly over that time. Counting starts with the first run of this version.
The battery's charge and discharge of the day are added up from its power, so what it does while the bridge is off is missing.
"This bill" estimates the grid cost of the whole running period: days without complete data get the average use of the
last 14 complete days, so it appears after the first full day.

The car location card needs no API key: Leaflet with a satellite view and a road
map, both from Esri. The browser needs internet access, and those map servers can tell
from the requested images which area is shown.

Below the map, the card names the road, a nearby place and the area. For this the bridge sends
the car's position to OpenStreetMap's free Nominatim service, but only while the page is open and
the car is at none of your saved places (farther than the radius in the settings from each), and at most every 200 m
and 15 seconds. At a saved place, or before you add one, no position is sent.

**Places (first-time setup):** add your home under Settings > Places, by its coordinates or with "Add the car's position"
while the car is there. You can save up to 20 places, such as an office or a second home, and choose the one from which the
distance to the car is measured; `distanceFromHomeKm` in the MQTT payload follows that choice. The distance is shown while the
car drives; with "Distance while parked" on (default off) also while it is parked, measured once until the car moves. The sun marks the home with
the solar panels: Auto adjusts charging only there, whichever place is chosen. Without any place, no distance is measured
and Auto leaves charging alone. The car counts as being at a place within 200 m, which you can change there (20 to 2000 m).
The places are kept in `data/places.json`; `HOME_LOCATION` and `HOME_RADIUS_KM` are no longer read from the environment.

For UI development, run the bridge and `npm run dev:web` side by side.

The page is in English by default; **EN / ไทย** in the header switches to Thai. The browser remembers the choice.

## Tesla charging control: Auto and Bypass

This affects only charging commands. Telemetry, MQTT publishing, notifications,
and distance calculation always keep running.

| Mode | Behaviour |
| --- | --- |
| Auto (`solar`, default) | Adjusts charging current from grid and battery power |
| Bypass (`bypass`) | Sends the slider's current once when you switch to it or move the slider, then leaves charging alone. Nothing is sent if the car already charges at that current. The page asks before every switch between the modes, but not when the slider moves |

Returning to Auto after sending more than `maxAmps` lowers the car to `maxAmps`
the next time it charges. A restart before that forgets this step.

Auto aims to charge from solar with as little grid power as possible:

1. Average grid import above `importThreshold` lowers the current by the
   whole excess at once (about 230 W per amp). While the home battery has solar
   to spare (rule 2), one amp more import is allowed first. A heavy load
   such as a water heater (over about 2A too much in 3 readings in a row) lowers
   it without waiting for the full average, and when that load ends the earlier
   current is restored in one command, less any amount that already imported too
   much before the load. `adjustDelay` still applies.
   Home battery discharge below 90% SOC counts as import.
2. Import below `zeroThreshold`, or the home battery charging faster than
   `batteryChargeThreshold` after subtracting the grid import, raises it by 1A.
   The battery rule also needs import at or below `importThreshold`.

To stay within `maxDailyCommands` Fleet API commands a day, Auto collects fresh samples after each
change, pauses raises for 3 to 10 minutes when a raise had to be undone, and keeps
the last 30 commands for lowering. The counter is stored per installation, so two
running copies can exceed the limit together.

The UI stores its changes in `data/settings.json`. You can also edit that file;
changes apply without a restart, and omitted keys keep their defaults:

```json
{ "chargeMode": "bypass", "bypassAmps": 32 }
```

| Setting | Default |
| --- | --- |
| `minAmpsWeekday` / `minAmpsWeekend` | 5 / 10 |
| `minimizeGrid` | false; true lets Auto lower to 5A on any day (switch on the charging card) |
| `maxAmps` / `maxAmpsMobile` | 16 / 13 (the mobile limit also applies to bypass) |
| `chargeHourStart` / `chargeHourEnd` | 9 / 17 |
| `importThreshold` / `zeroThreshold` (W) | 130 / 80 |
| `batteryChargeThreshold` (W) | 500 |
| `adjustDelay` (ms) / `gridAvgSamples` | 40000 / 15 |
| `maxDailyCommands` | 330 (10% of it, at most 30, is kept for lowering) |
| `publishInterval` (ms) | 3000; shortest time between MQTT messages of one device, 1000-30000 |
| `lowBatteryAlert` (%) | 25; one Telegram message when the home battery drops to this, and again only after it recovers 5% above it; 0-90, 0 = off |
| `utility` | `pea` (default) or `mea`: whose website the Ft is read from. Homes pay the same rates at both. Also asked in the first-start wizard |
| `tariffMode` | `tou`; `tiered` is the normal residential tariff |
| `tierLimit1` / `tierLimit2` (kWh per bill) | 200 / 400 |
| `tierRate1` / `tierRate2` / `tierRate3` (THB per kWh) | 3 / 4.1584 / 4.3583 (type 1.2, since the bills of September 2026) |
| `touPeakRate` / `touOffPeakRate` / `ftRate` (THB per kWh) | 5.7982 / 2.6369 / 0.1623 |
| `serviceCharge` (THB per month) / `vatPercent` | 24.62 / 7 |
| `billingDay` | 28; first day of a new bill, 1-28 |
| `offPeakDays` | Public holidays charged Off-Peak all day, besides weekends: `MM-DD` every year or `YYYY-MM-DD`, separated by commas. Press "Update holidays" in the settings once a year, in late December or January, for the lunar holidays; it reads the [MEA list](https://www.mea.or.th/electricity/electricity-tariffs/B0kv94Yol), which is the same for PEA. It only adds days; save afterwards |

The default rates are those of homes at low voltage, which are the same for PEA (provinces) and MEA (Bangkok,
Nonthaburi, Samut Prakan), so the choice of the utility does not change them (checked January 2027 against the
[PEA tariff](https://www.pea.co.th/our-services/tariff)). Ft changes every four months: press "Get Ft from PEA" (or MEA) in the settings, which reads it from the
[PEA](https://www.pea.co.th/our-services/tariff/ft) or [MEA](https://www.mea.or.th/our-services/service-rates/ft/statistics) website, and save. There is no official API, and the other rates have to be entered by hand. The tiered
tariff for homes that use up to 150 kWh a month (type 1.1.1, lower first tiers and a service charge of 8.19 THB) is
not calculated separately.

New rates count from the running bill. Finished bills keep the rates they had, which are stored in
`data/tariffs.json`; an Ft read this way counts from the bill of its first month, even if you save it later. This works for
changes saved in the web UI, not for edits of `settings.json`. Holidays and the billing day apply to all days. To
calculate all bills with the present rates, stop the bridge and delete `data/tariffs.json`.

Amps must be 5-32. Only use values that your car, breaker, and wiring support.
An invalid edit is ignored; an invalid file at startup means Bypass until fixed.

## Running a second copy for development

A Tesla refresh token works once, so only the server may renew it. Turn on **Settings > Connections >
Renew the Tesla token** there, and leave it off (the default) on every other machine. Such a copy uses the access token until it expires; to continue
after that, copy the file from the server. Check the switch again whenever you copy `data/settings.json` from one machine to another.

| Variable | When not set | |
| --- | --- | --- |
| `TESLA_COMMANDS` | on; off with `npm start` / `yarn start` | Charging commands. To test them in development, set `true` and set the server to Bypass for that time, or both adjust the car |

The server does not need it. `npm start` sets `SOLARFLOW_DEV=true` to turn the commands off; if you start a development copy
another way, such as with the VS Code debugger, set `TESLA_COMMANDS=false` in its `.env.local`.
A replaced `token.json` is picked up within a minute once the old token is about to expire, otherwise at a restart.
Every copy still publishes to MQTT and sends the other Telegram messages.

## Telegram notifications

- Every charging-current change made by the bridge.
- Fleet API daily limit reached: once, with the current the car stays at until midnight.
- A new Ft or missing Off-Peak holidays: once, when the bridge finds that the saved values no longer match PEA and MEA. It looks once per Ft period (four months) and once a year, between 9:00 and 20:00, and never changes a setting. If a website cannot be read for three days, one message says so.
- Home battery below 25%, once until it recovers.
- Tesla charging complete: once, when charging has stopped for a minute at the charge limit set in the car. A small top-up of a parked car does not notify again. If the bridge starts after charging has ended, there is no message.

When a device, MQTT, or Socket.IO delivers no data for 5 minutes, one message is sent, and another when the
data is back (MaxSky only from 9:00 to 17:00). If the inverter is silent for 5 minutes while the car charges at
home in Auto, within the active hours, the current is also lowered to the minimum once. In the page header a
device turns orange after 20 seconds without data and red after 60.

## TeslaMate distance from home

`distanceFromHomeKm` uses OSRM road distance only when TeslaMate speed is a
finite number greater than zero. When parked or speed is unavailable, it retains
the last distance without calling OSRM or recalculating Haversine. The cache is
in memory and starts as null after restart; other TeslaMate fields still update. While
moving, it falls back to Haversine if OSRM is unavailable, times out, has no route,
or cannot find a road within 200 meters of either endpoint. Invalid vehicle or
home coordinates preserve the last distance (or null if none exists). Existing `lat` / `lng` parsing is unchanged.

Set these in the web UI under **Settings > Places** (separate from the OSRM stack):

```text
OSRM address           http://192.168.1.15:3002
Longest wait (ms)      2000
Farthest road (m)      200
```

The default URL is `http://localhost:3002`; inside the bridge container,
localhost refers to that container, so use the reachable server address or
`http://osrm:5000` on a shared Docker network. A snapping radius checks road
availability, not exact geographic bounds: points just outside an extract may
still match a nearby road inside it. Routes constrained by an extract can differ
from routes on a full-country map. No live OSRM call is needed for build checks.

## Local road routing (OSRM)

Download your regional PBF manually and place it in `./data/osrm-bangkok/`.
The previous Bangkok wget command saves it as `thailand-latest.osm.pbf`, which
remains the default filename for compatibility; the name does not determine
coverage. For a custom extract including Pathum Thani, select that area in
[BBBike Extracts](https://extract.bbbike.org/). The ready-made Bangkok extract
is not verified to cover all surrounding provinces.

Set `OSRM_DATA_DIR` for another folder and `OSRM_MAP_NAME` for a different
filename stem (without `.osm.pbf`). Use only letters, numbers, hyphens, and
underscores in the stem. Preparation writes generated files beside the map.

Start the standalone routing stack (does not start the MQTT bridge):

```sh
docker compose -f docker-compose.osrm.yml up -d
docker compose -f docker-compose.osrm.yml logs -f map-prepare osrm
```

The first start runs the OSRM car-profile MLD pipeline using your downloaded
map before starting the API on host port 3002. Compose does not download maps.
Preparation can take a long time and substantial RAM/disk space; requirements
depend on the current map. API availability begins after preparation completes.
The bind-mounted folder persists the map and prepared routing files;
subsequent starts reuse them via `${OSRM_MAP_NAME}.ready` (default `thailand-latest.ready`). No map update runs automatically.

Example with an external folder:

```sh
OSRM_DATA_DIR=/path/to/maps docker compose -f docker-compose.osrm.yml up -d
```

Use the same `OSRM_DATA_DIR` for all Compose commands for this stack.

Example request using sample Bangkok coordinates (longitude,latitude order):

```sh
curl --fail 'http://localhost:3002/route/v1/driving/100.5018,13.7563;100.5231,13.7465?overview=false'
```

Read `routes[0].distance` in meters and `routes[0].duration` in seconds. Routes
use OpenStreetMap roads and do not include live traffic by default. From a
container on the same Compose network, use `http://osrm:5000`; containers in
other stacks need a shared network or a reachable host address.

Set `OSRM_PORT` to change the published port. Both OSRM services use the same
`OSRM_IMAGE` override; its default is the upstream `latest` image. For repeatable
deployments, pin it to a tested tag or digest. When changing OSRM versions,
rebuild the routing data with that same image.

Memory is capped independently: `OSRM_PREPARE_MEMORY_LIMIT` defaults to `1g`
and `OSRM_MEMORY_LIMIT` defaults to `512m`. Swap limits equal memory limits,
so these containers cannot consume additional swap. These are resource caps,
not guaranteed requirements: Thailand preparation or serving may exceed them
and be OOM-killed. On a small host, prepare the data on a larger machine using
the same OSRM image and copy the entire prepared folder, including
`<map-name>.ready`, back before starting. Measure serving memory before tuning.

Example optional `.env` for this standalone stack:

```env
OSRM_PORT=3002
OSRM_DATA_DIR=./data/osrm-bangkok
OSRM_MAP_NAME=thailand-latest
OSRM_PREPARE_MEMORY_LIMIT=1g
OSRM_MEMORY_LIMIT=512m
```

To update the map or rebuild after an image change, stop the stack, replace the
PBF if needed, and delete only `<map-name>.ready` in your map folder. Then force
recreation so preparation runs again. Bind-mounted data is not deleted by `down`.

```sh
docker compose -f docker-compose.osrm.yml down
# Replace the map and remove <map-name>.ready in your map folder here.
docker compose -f docker-compose.osrm.yml up -d --force-recreate
```

Source: [OSRM Docker setup](https://github.com/Project-OSRM/osrm-backend#using-docker).
Map data: [Geofabrik Thailand](https://download.geofabrik.de/asia/thailand.html),
from OpenStreetMap contributors under ODbL; preserve applicable attribution
when displaying or distributing results.

## License

[MIT](LICENSE). Map data, fonts, and icons keep the licenses of their owners.

```
VDO Review
https://www.youtube.com/watch?v=9lNPaSw_YSI
https://www.youtube.com/watch?v=xFBoSVY-uW4
https://www.youtube.com/watch?v=-lBEV8wjUfk
https://www.youtube.com/watch?v=PvaOxBSYhOM
```

<p float="center">
<img src="https://github.com/X-c0d3/socketio-to-mqtt-bridge/blob/main/screenshot/image1.jpg"  width="ุ600">
<img src="https://github.com/X-c0d3/socketio-to-mqtt-bridge/blob/main/screenshot/image2.jpg"  width="ุ600">
<img src="https://github.com/X-c0d3/socketio-to-mqtt-bridge/blob/main/screenshot/image3.jpg"  width="ุ600">
<img src="https://github.com/X-c0d3/socketio-to-mqtt-bridge/blob/main/screenshot/image4.jpg"  width="ุ600">
<img src="https://github.com/X-c0d3/socketio-to-mqtt-bridge/blob/main/screenshot/image5.jpg"  width="ุ600">
</p>
