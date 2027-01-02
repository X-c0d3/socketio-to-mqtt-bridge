# AGENTS GUIDE
Purpose: give autonomous agents enough context to extend SolarFlow (package and container name `solarflow`) safely, consistently, and quickly.
Keep environment secrets private, prefer deterministic commands, and document anything surprising.

## PROJECT ANALYSIS (2026-10-06)
- This is a long-running TypeScript/CommonJS process, with an web UI (optional password) (Fastify API plus a Svelte page). Socket.IO telemetry drives MQTT publishing and automatic Tesla charging-current commands.
- Dependencies include Socket.IO client 2.x, MQTT 5.x, Axios, JSDOM, dotenv, and fs-extra. Socket.IO client stays at 2.x, because 3.x and later cannot connect to the 2.x server; its `parseuri` advisory (moderate) cannot be fixed there and only concerns the text of `SOCKET_IO_URL`. TypeScript stays at 6.x, because `ts-node` needs the compiler API that 7.x no longer has. `overrides` in `package.json` lifts `glob` for `@fastify/static`; remove it once that package asks for a fixed version.
- TypeScript targets ES6 with `strict`, `esModuleInterop`, `resolveJsonModule`, and `skipLibCheck`; `rootDir` is the repository root, so the entrypoint compiles to `dist/src/index.js`.
- `npm run build` and `npm test` (Node's built-in test runner with ts-node) are the available checks. No lint, formatter, or CI workflow is present. Neither check verifies network integrations or charging safety.
- README currently contains video links and screenshots, not setup instructions or quota documentation. Use code and this guide for current behavior.
- Existing local edits may be in progress. Inspect `git status --short` before editing and preserve them; this analysis updates documentation only.

## EVENT FLOW AND PAYLOAD CONTRACT
1. Subscribe to `AppConfig.SOCKET_IO_EVENT`, sanitize `data.deviceName` by replacing non-alphanumeric characters with `_`, and skip missing device names.
2. Apply the per-device throttle first; suppressed events make no HTTP requests. Only `Huawei_SUN2000_10K_LC0` receives Tesla enrichment: `TeslaSnapshot.ts` fetches TeslaMate and Wall Connector `vitals` in parallel (single-flight), then `tesla.wallCharge`, `tesla.teslaMate`, and `tesla.fleetApiCounter` are attached.
3. For a charging Tesla with an open Wall Connector contactor, synthesize charging state and estimate mobile-charger current from TeslaMate kW using 230V. Both service results must exist for this fallback.
4. The publish waits at most 2.5s for Tesla data and 1s for charging control, then uses the latest snapshot/counter. Control is skipped when the snapshot is older than 15s. Errors in enrichment or battery handling are logged and the payload is still published.
5. `LVTOPSUN_BATTERY` updates shared discharge power from `abs(deviceState.energy)` when discharging below 90% SOC. `LowBatteryNotifier.ts` sends one Telegram message when SOC drops to the `lowBatteryAlert` setting (default 25%, 0 = off) and re-arms 5% above it; a message Telegram did not accept is tried again after a minute. By user decision it only reports a drop: SOC must first be seen above the level, so midnight, a restart, or a changed setting next to a low battery is silent.
   - `ChargeCompleteNotifier.ts` sends one Telegram message when charging has stopped for 60s at the car's own charge limit (TeslaMate `charge_limit`, 1% tolerance), at home or away and in both charge modes. It must see charging first, so a restart next to a full car is silent; driving, a changed limit, or a 5% drop re-arms it.
   - `DeviceWatch.ts` checks every 10s which sources went silent (this timer also refreshes the Tesla data when inverter telemetry stops). `SilenceNotifier.ts` sends one Telegram message after 5 minutes and one when the data is back; sources that stop together share it. While Socket.IO is down its devices are not reported separately, MaxSky counts only from 9:00 to 17:00, and a device never seen since the start is not reported.
   - When the inverter is silent for 5 minutes, `lowerWithoutTelemetry` in `ChargeController.ts` lowers the car to the minimum once per silence (at most 3 attempts), only in Auto, at home, while charging, and within the active hours. By user decision; without it the car would keep its last amps without sun.
6. Run solar charging control for the Huawei device unless TeslaMate indicates charging away from home, then publish JSON with QoS 1 and retain enabled.
- Required telemetry fields include `deviceName`, inverter `deviceState.grid_power` / `pv_power` (treated as kW), and battery `deviceState.isDischarging` / `soc` / `energy` (energy is treated as W in control). Verify upstream units before changing calculations.
- Throttling is event-driven, not a trailing-edge debounce: there is no timer to publish the final suppressed payload. Publish timestamps are recorded after processing, without waiting for publish acknowledgement.

## CHARGING POLICY AS IMPLEMENTED
- Control is called by telemetry, not an interval. State is module-scoped and assumes one vehicle/inverter.
- `chargeMode` in `data/settings.json` selects the policy: `solar` (UI: Auto; default, the rules below) or `bypass` (no automatic commands; a non-null `bypassAmps` is sent once while charging, with at most 3 attempts, counted toward the quota). By user decision, the UI sends the slider value on switching to Bypass and 0.8s after the slider rests. Every mode switch asks for confirmation; the slider does not. No command is sent when the car already charges at that value, unless another value was sent within `adjustDelay` (the reading may be old). By user decision, this switch affects only Tesla charging commands; do not add switches that stop telemetry, MQTT publishing, or notifications.
- After a bypass that sent more than `maxAmps`, solar sends `maxAmps` once when charging, even outside the charge window. This pending restore is in memory and is lost on restart.
- Default minimum current is 5A on Bangkok weekdays and 10A on weekends; the `minimizeGrid` setting makes it 5A on any day. Default maximum is 13A for detected mobile charging and 16A otherwise.
- First control call loads persisted Fleet state, synchronizes current, sends a notification, and returns without issuing a command.
- Samples use `max(import power, batteryDischargePower)`. `grid_power` is negative when importing and positive when exporting (confirmed 2026-12-26 against Home Assistant); exporting counts as zero import, so it raises the current. The inverter's own `load_power` adds the signed grid value, so it is too low while importing; the UI uses PV minus grid instead.
- After the adjustment delay, commands require current >=1A (readings below 5A count as 5A), a closed contactor, positive PV, the charge window, enough samples, changed amps, and remaining quota. SOC/charge limit are logged, not additional stop conditions.
- Average import above `importThreshold` lowers current by the whole excess at once (excess / volts, using the lower of the full and the most recent third of the average, at least 1A); while battery charging minus import exceeds `batteryChargeThreshold`, the limit is 1A higher (hysteresis, so that a raise near the threshold is not undone). Three readings in a row more than 2A above the threshold lower it without the full average (`checkHeavyLoad`); if the house load itself rose, the earlier amps are restored in one command when it ends, otherwise (a cloud) raises stay 1A. `adjustDelay` applies to all of these. Import below `zeroThreshold`, or average LVTOPSUN charging power minus average import above `batteryChargeThreshold` (default 500W), raises it by 1A. User goal: solar charging with minimal grid import, within a hard limit of 330 free Fleet API commands per day. Samples are cleared after each command; a raise undone within 5 minutes pauses raises for 3-10 minutes (feed-in is off, so unused solar is lost); the last 30 commands (10% of a smaller limit) are reserved for lowering.
- The daily limit is the `maxDailyCommands` setting (default 330 in `Settings.ts`; the UI asks before saving more); pricing comments are historical assumptions, not verified current Tesla pricing. Reaching the limit sends one Telegram message. This quota gates only the controller, not every exported Fleet command.
- Charging settings and `publishInterval` are not environment variables: defaults are in `src/services/Settings.ts` (hours 9-17, `importThreshold` 130 W, `zeroThreshold` 80 W, `adjustDelay` 40000 ms, `gridAvgSamples` 15) and changes in `data/settings.json`.

## KNOWN LIMITATIONS TO ACCOUNT FOR
- Control passes are single-flight. Reads and writes of `token.json` in `TeslaFleetApi.ts` go through one queue (`withTokenFile`); keep it that way, or a counter update can restore a used refresh token.
- Tesla services return `null` on fetch failures, which skips charging control. Missing/zero coordinates currently make `isAtHome` return true. Without a saved place it returns false, so nothing is controlled.
- `getValidToken` renews the token 30 minutes before it expires through `TokenKeeper.ts`: concurrent callers share one renewal, failures are retried after 1, 5, and then every 15 minutes, and only the first failure and the recovery are sent to Telegram. The old token stays in use until it expires. `startTokenRenewal` checks every minute, independent of telemetry, the car, and the web UI. `token.json` is read again before each renewal attempt, so tokens from a new login are picked up without a restart (within 15 minutes). The setting `teslaTokenRenewal` = `off` (the default, by user decision; an old `TESLA_TOKEN_REFRESH` is imported once, and an import of an env file without it turns renewal on) never renews, and only reads `token.json` again every minute near or after expiry. New tokens that cannot be saved stay in use in memory and are saved with the next write. File writes are not atomic.
- Axios errors contain request secrets. Log them only through `describeError` (`src/util/SafeError.ts`), and never copy token values into documentation or diagnostics.
- Fleet sets a global Axios HTTPS agent with `rejectUnauthorized: false`; importing it affects other Axios consumers too. Do not propagate this TLS bypass into new code.
- The command counter is saved before each command, so failed attempts count. It is per installation. Daily reset uses host-local dates.
- Notifications announce a charging change before the API result.
- Connection values are checked when saved and when read (`src/services/Connections.ts`); a wrong one in the file is left out with a warning. Add a check there for every new one.
- Shutdown (SIGINT and Docker's SIGTERM) saves `energy.json`, then exits immediately without awaiting MQTT flushing or in-flight commands.
- `.dockerignore` keeps `.env*` and `data` out of the image. `.gitignore` ignores every `.env*` file. There is no sample env file, by user decision: a new setting belongs in the web UI.

## BUILD / LINT / TEST COMMANDS
- Install dependencies: `npm install`
- Start in watch mode (ts-node + nodemon): `npm start`; by user decision it sets `SOLARFLOW_DEV=true`, which turns `TESLA_COMMANDS` off unless `.env.local` turns it on. Token renewal does not depend on it: it follows the setting `teslaTokenRenewal`
- Production build: `npm run build` (`build:server` to `dist/src`, `build:web` to `dist/web`)
- Type-check the web UI: `npm run check:web`; web dev server with API proxy: `npm run dev:web`
- Run compiled app locally: `node dist/src/index.js`
- Run tests: `npm test` (runs every `src/**/*.spec.ts`; specs are excluded from the build and must not import modules that load env or call networks)
- Run a single test: `node --require ts-node/register --test path/to/file.spec.ts`
- Formatters/lints are not configured; if you introduce ESLint/Prettier add scripts named `lint` / `format` and document their usage here.
- Docker build: `docker build -t solarflow .`
- Docker Compose (mounts persistent token): `docker compose up --build`
- Standalone regional routing: manually place a PBF in `OSRM_DATA_DIR` (default `./data/osrm-bangkok`) named `${OSRM_MAP_NAME}.osm.pbf` (default stem `thailand-latest`, retained for compatibility with the earlier wget command). Run `docker compose -f docker-compose.osrm.yml up -d`; prepares car-profile MLD data with 2 threads and serves on host port 3002 by default. The marker is `${OSRM_MAP_NAME}.ready`; remove it after replacing a map. Coverage depends on the downloaded extract, not its filename. See README. This stack does not download maps or alter bridge distance calculation.

## RUNTIME & CONFIG BASICS
- By user decision, connections, credentials, and the web password are not environment variables: they are in `data/settings.json` under `connections` and edited in the web UI (first-start wizard `web/src/SetupWizard.svelte`, later the Connections tab, with Telegram and the password in General and OSRM in Places by user decision; fields and help texts in `web/src/connections.svelte.ts`, where every field needs a help text). `AppConfig` (`src/constants/Constants.ts`) reads them on each use, so never copy a value at import. Device names stay hardcoded in `src/index.ts`, by user decision. Without `connections` in the file, the old environment variables are imported once; afterwards they are ignored.
- `connections` is kept apart from `Settings`: never put it in the status, in `SettingsStore.get()`, or in a log. Secrets are never sent to the page, only whether they are set. By user decision the web password is optional here too. `connectionsChanged` in `src/index.ts` reconnects MQTT and Socket.IO. Required: Socket.IO address and event, MQTT broker and topic prefix; everything else must work when empty.
- `data/settings.json` holds secrets and is not in git; never read its values for routine work or add it back.
- Still in the environment, all optional, because they belong to a machine and not to the installation: `WEB_PORT`, `TESLA_COMMANDS` (and `SOLARFLOW_DEV`, set by `npm start`). Loaded from `.env.local` (preferred) or `.env`; with Docker from `environment` in `docker-compose.yml`.
- Env files and `data/token.json` resolve relative to `process.cwd()`; run from the repository root. Existing process env values take precedence over dotenv defaults.
- `data/token.json` must exist before invoking Tesla Fleet APIs; it stores OAuth tokens plus the daily command counter.
- Never commit `.env*`, `data/token.json`, or `data/settings.json`. Compose does not read `.env`, by user decision; a `docker-compose.override.yml` does it once for an upgrade, see README.
- Persisted Fleet fields include `access_token`, `refresh_token`, `expires_at` (epoch milliseconds), `dailyCounter`, and `lastUpdate` (ISO date); refresh also writes `expires_in` and `id_token`. Do not open real token files for routine analysis/tests.
- MQTT topics follow `MQTT_TOPIC_BASE/${deviceKey}/state`; publishing is active with `{ qos: 1, retain: true }` in `src/index.ts`.
- The `publishInterval` setting (default 3000 ms) throttles per-device MQTT publishes, and with them the pace of the charging samples.

- Runtime settings: optional `data/settings.json` overrides the defaults and is re-read when changed, no restart needed. An invalid edit keeps the previous settings; an invalid file at startup means bypass. See README.

- Web UI: the password (optional; in the General tab, by user decision; stored as a scrypt hash; unset means no login and local host names only, by user decision) and `WEB_PORT` (default 3080; Compose publishes it on host port 3004). Sessions and logs are in memory only. By user requirement, never write logs to disk or browser storage; Compose uses `logging.driver: none` for this reason.

## REPO LAYOUT REFERENCE
- `web/`: Svelte page, built by Vite into `dist/web`. `src/web/`: Fastify server, login, settings API, and the `/api/events` stream (status and logs).
- The web UI is in English (default) and Thai: write `t('English text')` and add the Thai text to `web/src/th.ts` (`npm run check:web` reports a missing one). The language and the views of the car card (`car-card-view`) and the energy card (`energy-card-view`) are the only things kept in browser storage. Logs, notifications, and server errors are English.
- `web/src/AutoStatus.svelte`: header icon for what Auto is waiting for, from `getAutoState` in `ChargeController.ts` (display only).
- `web/src/LinkStatus.svelte`: connection list in the header; pointing at (or tapping) a device shows its live details from the status stream. Each entry has its own icon: green is connected, red and crossed out is offline (no visible word, by user decision), gray is waiting, orange with the seconds is a device that sent nothing for 20 s. The Fleet API entry shows when the token expires and was last renewed, and the last `token.json` update, from `getFleetTokenInfo` (times only; never send a token to the page). It is red only after a failed renewal.
- MaxSky (DC-coupled solar charger with two PV inputs) does not come through Socket.IO: `src/index.ts` subscribes read-only to `${MQTT_TOPIC_BASE}/SOLAR_OF_THINGS/state` and `MaxSky.ts` parses it, for the web UI only. It feeds panel plus battery power (rated 5kW) into the Huawei PV2 input, so Huawei `pv_power` includes battery discharge; the UI therefore prefers MaxSky `pv_total_power` as solar power. Control still uses the inverter values. `PowerBackup` is a different device (header entry "OffGrid").
- `web/src/EnergyFlow.svelte`: the "Energy now" card. Today's import and use come from `/api/energy`; "Own power today" is the part of today's use that was not imported, solar today is MaxSky's `pv_energy_today` (the inverter's daily yield also counts battery power), and the battery time is an estimate from the present power. The card switches between "Flow" and "System" (`EnergySystem.svelte`, after the user's Home Assistant card: panels and battery on the MaxSky, which feeds the Huawei); `PowerLine.svelte` draws the lines of both. On a day when counting began after midnight, the inverter's daily values are used instead (`energyToday` in `energy.ts`). Text fills the free places in the drawings; they must keep the same size and not make the card higher. "Backup" is `PowerBackup` (AC `active_power`), a part of the home's use as on the user's Home Assistant card, and hidden without data.
- `web/src/BatteryHistory.svelte`: 24-hour battery level in the LVTOPSUN card, in the place of the level bar, from `batterySoc` / `batteryKw` in `History.ts`. By user decision it must not make the card higher, because the cards beside it share the row; the text for the pointed time is shown in the card header for this reason.
- `web/src/SettingsForm.svelte`: the settings in four tabs, by user decision; give a new group in `GROUPS` its `tab`. All tabs stay in the page under one Save, and a wrong value in a hidden tab opens that tab.
- `web/src/MapPanel.svelte`: Leaflet map of the TeslaMate position, with Esri satellite and road tiles (no API key); by user decision the road map is Esri's, because it names more roads and places in the country than OpenStreetMap. The pin glides between positions for as long as the last update took; jumps over 2km are immediate. Dragging stops following until "Follow the car". The satellite view has Esri's road names and place names over it, which are sparse in the country. Esri has level 19 photos only in some areas; `satellite.ts` shows the enlarged level 18 at once and the sharp photo over it where there is one, so that a moving map has no gaps. A new tile host must be added to the CSP in `src/web/Server.ts`, and tiles need `referrerPolicy` because the page sends no referrer.
- `web/src/CarView.svelte`: the "Car" view of the map card, the picture `web/public/model-y-juniper.webp` (from the user, background removed) with the car's state over it, as in Home Assistant; the highlights use the picture's pixels. Doors, windows, Sentry, and lock come from the icon tooltips on the TeslaMate page (`src/util/CarIcons.ts`); the page reports all doors together. Each door, window, trunk, and frunk comes from TeslaMate's retained MQTT topics (`src/services/CarOpenings.ts`, `TESLAMATE_MQTT_TOPIC`, default `teslamate/cars/1`), for the web UI only; null means unknown. By user decision its layout, colours, icons (`mdi.ts`), and font (Roboto) follow the user's Home Assistant card, on white.
- `web/src/CarCommand.svelte`: wake up, start, and stop buttons, and `TrunkButtons.svelte` for the trunk and frunk, by user request. The bridge also refuses a trunk command while the car drives or its data is older than a minute. The trunk command toggles, so the page asks by the known state and does not send when it changed meanwhile. The Fleet API cannot close the frunk. Each asks for confirmation and goes through `POST /api/car-command` to `sendCommand` in `ChargeController.ts`, which shares the counter, the daily limit, and the lock with automatic control. Off with `TESLA_COMMANDS=false`. Do not send Fleet commands from the UI any other way.
- `src/services/PlacesStore.ts` / `Places.ts`: the user's saved places in `data/places.json` with the radius (`radiusM`, default 200) (by user decision instead of `HOME_LOCATION` and `HOME_RADIUS_KM` in the environment), edited in `web/src/PlacesEditor.svelte` and saved through `PUT /api/places`. `active` is only for the distance; `solar` is the home where charging is controlled (`isAtHome`). Never use the active place for charging: the inverter readings are those of the solar home. Not in `settings.json`, for the same reason as the tariffs. Never log coordinates.
- `src/services/PlaceFinder.ts` / `CarPlace.ts`: names of the road, a nearby place, and the area under the map, from public Nominatim. By user decision the car's position is sent only while it is certainly at none of the saved places (`getAwayPosition` in `BridgeStatus.ts`; no saved place means no request). Asked only for an open page, at most every 200m and 15s, one request per second. For the web UI only, never in the MQTT payload. The map opens on the road view at level 16, where roads and places have names.
- `src/services/BridgeStatus.ts`: status shown in the UI; `src/services/History.ts`: 24-hour in-memory chart data; `src/util/LogBuffer.ts`: captured console output with secret redaction. `src/util/CaptureConsole.ts` must stay the first import in `src/index.ts`.
- `src/services/EnergyMeter.ts`: daily kWh from the differences of the Huawei lifetime counters (`gridImportEnergy`, `gridExportEnergy`, `accumulatedEnergy`), in `data/energy.json`. Whole-home use is import + produced - export. Do not integrate power instead: the counters keep the totals right across restarts. Only the battery's charge and discharge of the day are integrated (`addBattery`), because it has no counter; gaps over 5 minutes and the time the bridge is off are missing. It stores kWh at 9:00-22:00 and outside, never THB or On-Peak, so changed holidays apply to past days. Wrong readings are ignored; a jump that lasts 10 minutes counts as a replaced meter.
- `src/services/FtRate.ts`: reads the homes' Ft from the web page of the chosen utility (setting `utility`, `pea` or `mea`, by user decision also asked in the wizard; no official API exists), when the user presses the button in the settings (`GET /api/ft-rate`) and for `TariffWatch.ts`. It fills in the form, never saves, and gives nothing when the page reads differently. `utility` does not change the calculation: homes pay the same at both. The holidays always come from MEA, because PEA publishes only a picture.
- `src/services/HolidayPage.ts`: the Off-Peak holidays of the latest year from MEA's web table (PEA has the same days, but only as a picture), only on the button in `HolidayEditor.svelte` (`GET /api/holidays`). It only adds days to the form and names the ones MEA does not have. Do not use a calendar of public holidays: substitution and special holidays are On-Peak. `src/util/LunarHolidays.ts` names the lunar days, because the setting stores dates only.
- `src/services/TariffWatch.ts`: tells by Telegram when the saved Ft or holidays no longer match the websites, or when those fail three days in a row. By user decision it asks rarely: once per Ft period and once a year (daily, then weekly, while it fails). `data/tariff-watch.json` keeps that across restarts. It never changes a setting.
- `src/services/TariffHistory.ts`: the rates of finished bills in `data/tariffs.json`, written when rates are saved in the web UI; by user decision a change counts from the running bill and finished bills stay. Changing a default rate in `Settings.ts` bypasses this and recalculates past bills of users who never saved that rate. It is not in `settings.json`, because an older version would refuse the unknown key and turn charging control off.
- `src/services/ElectricityBill.ts`: pure bill calculation for the TOU and the tiered tariff (`tariffMode`), also imported by the web UI (use `import type` there). By user decision the monthly view follows the billing period, which starts on `billingDay` (28). `web/src/BillPanel.svelte` shows it in the place of the logs, one or the other, also by user decision. With three columns it ends level with the battery and inverter cards (`rowsHeight` in `App.svelte`), also by user decision.
- `src/index.ts`: MQTT + Socket.IO bridge entrypoint.
- `src/constants/Constants.ts`: env loader, one-time import of old env values, and `AppConfig`. `src/services/ConnectionTester.ts`: the connection tests of the web UI.
- `src/services/Wallconnector.ts`: pulls Wall Connector vitals.
- `src/services/TeslaMate.ts`: scrapes TeslaMate UI, returning structured data.
- TeslaMate `distanceFromHomeKm` is measured from the active place and retains its last in-memory distance without any calculation or OSRM call when parked or speed is unavailable, except once after the active place changes, and once per parked position (50m) when `whileParked` in `places.json` is on (default off, by user decision, to save OSRM work; `src/util/DistanceCheck.ts`) (null until first valid moving result after restart); only finite `speed > 0` prefers OSRM road distance (meters converted to kilometers), falling back to `getDistanceFromHomeKm` on timeout, errors, missing routes, or unavailable road coverage. `AppConfig.OSRM_URL` defaults to `http://localhost:3002`, timeout to 2000ms, and maximum snapping distance to 200m (`OSRM_MAX_SNAP_DISTANCE_METERS`). This snapping limit detects unavailable coverage, not an exact map polygon: points near an extract boundary may still snap inside. An OSRM failure is logged once per reason, and once on recovery; meanwhile `waypoint_name` is `UNKNOWN_ROAD`. Invalid coordinates preserve the cached distance, initially null. Other telemetry and lat/lng continue updating. Preserve existing `parseLocation` behavior for lat/lng consumers.
- `src/services/ChargeControl.ts`: solar-aware charging logic with Fleet API throttling.
- `src/services/TeslaFleetApi.ts`: OAuth/token lifecycle + vehicle commands.
- `src/services/ChargeController.ts`: charging modes and logic with injected dependencies (testable without network or env); `ChargeControl.ts` wires the real services.
- `src/services/SettingsStore.ts` / `Settings.ts`: validated runtime settings and their defaults; `src/services/TeslaSnapshot.ts`: shared Tesla data refresh.
- `src/util/*.ts`: cross-cutting helpers (timezones, notifications, filesystem).
- `src/types/*.ts`: domain types for Tesla data structures.
- `Dockerfile`, `Dockerfile_ARM`, `docker-compose.yml`: packaging/deployment scaffolding.

## DEV WORKFLOW EXPECTATIONS
- Favor TypeScript-first workflows; avoid plain JS additions unless unavoidable.
- Run `npm run build` before shipping to ensure strict-mode compilation passes.
- Container builds should follow the provided Dockerfiles; keep ARM + x86 parity when editing dependencies.
- If you add scripts or tooling, update this file so subsequent agents share the same playbook.

## CODING STYLE: GENERAL
- Follow existing file headers (author attribution) if editing legacy modules; skip for new ones unless relevant.
- Use TypeScript `strict`-mode friendly code: no implicit `any`, avoid `as any` unless justified with a comment.
- Prefer pure functions and small modules; keep side effects near entrypoints (`src/index.ts`).
- Stick to single quotes, trailing commas where TypeScript allows, and 2-space indentation (matches current code).
- Avoid non-ASCII characters unless user-facing strings require them.
- Keep functions under ~50 lines when possible; break out helpers in `src/util` or per-service folders.
- Align console/log prefixes with emoji convention already used (⚠️/✅/ℹ️) when meaningful.

## IMPORTS & MODULE STRUCTURE
- Group imports: Node built-ins first, third-party packages next, project-relative modules last.
- Use default vs named imports consistently with package style (e.g., `import io from 'socket.io-client';`).
- Avoid deep relative traversals; prefer `../` steps but do not introduce path aliases unless you update `tsconfig.json`.
- Remove unused imports immediately—`tsc --noUnusedLocals` is not enabled but keep hygiene manually.

## TYPES & INTERFACES
- Define reusable interfaces/types in `src/types/` to keep services lean.
- Export factory helpers (e.g., `createEmptyTeslaMate`) for initialization defaults instead of duplicating objects.
- Use discriminated unions or literal types for stateful enums (`'UP' | 'DOWN'` etc.); add explicit enums when values are shared.
- Prefer `const` objects for config and re-export named properties, mirroring `AppConfig`.
- When dealing with third-party responses, type as `AxiosResponse<Foo>` only when necessary—otherwise return domain types.

## NAMING CONVENTIONS
- Files: PascalCase for types, camelCase for utilities, Capitalized Service names inside `src/services`.
- Variables: `camelCase`; constants/immutable module-level values: `UPPER_SNAKE` or `const camelCase` depending on scope.
- Promises returning booleans should be prefixed with verbs (`setChargeCurrent`, `wakeUp`).
- Event handlers should describe source + action (`socket.on('connect_error', handler)`).

## ERROR HANDLING & LOGGING
- Always catch `axios` errors; log `error.response?.data || error.message` to keep outputs useful.
- When retries/backoffs exist, share the running attempt as in `TokenKeeper.ts` to prevent stampedes.
- For user-facing alerts (Telegram), degrade gracefully: log locally even if API call fails.
- Never swallow errors silently; return `null`/`false` and log context if a service layer fails so upstream callers can branch.
- Use `console.error` for unexpected failures, `console.warn` for transient config issues, `console.log` for normal flow.

## ASYNC, TIMERS, AND STATE
- Keep charging timing/sample defaults in `src/services/Settings.ts`; `AppConfig` (`src/constants/Constants.ts`) is for connections, credentials, and other per-installation values.
- Store mutable shared state at module scope only when absolutely needed (e.g., `lastPublishTime`); otherwise pass explicitly.
- Always clear intervals/timeouts on shutdown hooks if you add new ones; `process.on('SIGINT')` already tears down MQTT/Socket trains.

## MQTT & SOCKET.IO NOTES
- Use `AppConfig.SOCKET_IO_EVENT` for the subscription; the hardcoded sanitized Huawei device key decides which payloads receive Tesla enrichment.
- Debounce publishes per-device; if you adjust logic, leave comments describing edge cases (rapid-fire inverter telemetry, etc.).
- Preserve QoS 1 / retain true unless the requested behavior requires changing them.
- Avoid blocking operations inside Socket.IO handlers—offload heavy work to helper functions or background loops.

## TESLA FLEET API SAFETY
- Never log raw tokens; redact to last 4 chars if debugging.
- Preserve the shared renewal and the retry delays in `TokenKeeper.ts`. A refresh token works once, so never run two bridges that renew the same `token.json`; turn off `teslaTokenRenewal` (Settings > Connections) on the second.
- Respect the `maxDailyCommands` setting; update its default and the README if economic limits change.
- Persist every counter mutation through `updateCommandCounter` to keep the on-disk state canonical.

## TELEGRAM NOTIFY
- Telegram bot credentials live in the connections; do not hardcode. Without them, `sendTelegramNotify` only logs.
- `sendTelegramNotify` currently logs every outgoing message—keep that behavior for auditing.
- If you expand notifications, reuse these helpers; don't duplicate request code.
- `src/index.ts` raises Node's per-address connect timeout from 250 ms to 2 s. Telegram needs about 300 ms from Thailand; without it every message fails with `ETIMEDOUT AggregateError`.

## TIME / LOCALE UTILS
- Always display timestamps via `toLocalDateTimeTH` or `dateToLocalDateTimeTH` for Bangkok accuracy.
- Use `isInTimeWindow` for charge windows; do not reinvent timezone math.

## DOCKER & DEPLOYMENT
- OSRM Compose caps preparation memory at `1g` (`OSRM_PREPARE_MEMORY_LIMIT`) and serving at `512m` (`OSRM_MEMORY_LIMIT`), with no additional swap allowance. These caps may cause OOM on Thailand data; prepare on a larger host if needed and measure runtime needs. See README.
- Base images: Node 26 Alpine (LTS until April 2029) for x86/ARM, the same version as `.nvmrc`; keep dependency parity when adding OS packages.
- Production containers should run `node dist/src/index.js`; never rely on `ts-node` in final images.
- Compose binds the whole `./data` directory (`token.json`, `settings.json`, `energy.json`, `tariffs.json`, `tariff-watch.json`, `places.json`); settings and energy totals are replaced by rename, which does not work on a single-file mount.
- Both Dockerfiles are multi-stage but currently copy all builder `node_modules`, including dev dependencies; production pruning is not implemented.
- Both Dockerfiles use `/app`. Compose builds `Dockerfile` (x86 and arm64) and mounts `./data` at `/app/data`.
- x86 installs openssl, busybox-extras, and curl in the builder only; ARM does not. Neither final stage receives those builder OS packages.
- Do not run `npm start`, the compiled app, or Compose as a routine documentation/build check: they connect to configured services and may publish telemetry, send notifications, refresh tokens, or change charging current.

## TESTING STRATEGY (FUTURE-PROOFING)
- Tests cover charging decisions, modes, and settings. Socket.IO, MQTT, and Tesla integrations have no committed tests.
- Favor integration tests that simulate Socket.IO payloads and assert MQTT publishes.
- Mock Tesla APIs with adapters so tokens are never touched during unit tests.

## DOCUMENTATION & COMMENTS
- Only add comments when intent is non-obvious (e.g., throttle math, Fleet quotas).
- Update this AGENTS guide whenever tooling, scripts, or workflows change.
- Keep README/AGENTS consistent; if you diverge update both.

## GIT & CHANGE MANAGEMENT
- Never revert user changes; operate incrementally.
- Only commit on request; otherwise leave workspace dirty for the user to inspect.
- Reference files using inline code (e.g., `src/index.ts`) when writing PR/commit summaries.
- If you add new secrets/configs, extend `.gitignore` accordingly.

## WHEN ADDING NEW FILES
- Place services in `src/services`, utilities in `src/util`, and types in `src/types`.
- Export everything from its file (named exports preferred) to keep tree-shaking friendly.
- Keep filenames descriptive; avoid generic names like `utils2.ts`.

## REVIEW CHECKLIST BEFORE HANDOFF
- `npm run build` succeeds with no TypeScript errors.
- Secrets are not logged or committed; `.env*` untouched.
- Docker context builds successfully when relevant files changed.
- Telemetry/notification side effects are mocked or gated in unit tests.
- Documentation updated (README/AGENTS/inline comments) when behavior changes.

## LAST NOTES FOR AGENTS
- Prefer platform read/search tools when available; otherwise use `rg --files` / `rg` for repository inspection. Exclude env files, token data, dependencies, and generated output from broad searches.
- Prefer `apply_patch` for focused edits; avoid overwriting entire files unless intentional.
- Be explicit about command outputs when summarizing for the user; they do not see raw terminal logs.
- Treat embedded credential-like values as sensitive; use env vars for deployments and never reproduce credentials in handoffs.
- When uncertain, choose sensible defaults and explain them rather than blocking on questions.
