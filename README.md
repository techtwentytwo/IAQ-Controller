# IAQ Controller

An open-source controller for whole-house ventilation and dehumidification. A Raspberry Pi runs an ERV that
exhausts bathrooms and other wet rooms through zoned dampers, and a whole-house dehumidifier that shares the ERV's
supply duct. It decides when each piece of equipment runs, sequences the dampers, tracks filter life by airflow,
and serves a live web UI to any phone, tablet or computer on the home network. No cloud service, no subscription:
it keeps working with the internet down.

**[Try the live demo](https://techtwentytwo.github.io/IAQ-Controller/)**: the real UI in your browser, running on
simulated equipment. It opens mid-cycle: a shower zone and the dehumidifier were started from the UI, and they
finish on their own (the dehumidifier after 20 seconds, the zone after 45), or you can cancel them first. Click any
zone, the ERV or the dehumidifier to start a call and watch the dampers and airflow respond. Settings → Ventilation
shows the ASHRAE 62.2-2025 calculator filled in for a sample house, with the blower-door infiltration credit and the
filtration credit.

![Overview: exhaust zones, ERV, dehumidifier and supply dampers, with live airflow](docs/img/overview-light.png)

| Dark mode | Phone | Runtime trends | Filter life |
|---|---|---|---|
| ![Dark mode](docs/img/overview-dark.png) | ![Phone layout](docs/img/phone.png) | ![Runtime trends](docs/img/trends.png) | ![Filter life](docs/img/filters.png) |

<img src="docs/img/panel.jpg" alt="The controller panel: Raspberry Pi with input and relay cards, terminal strips, 24 VAC transformer and interposing relays" width="420" align="right">

**The panel.** A Raspberry Pi with stacked 16-input and 16-relay cards, DIN-rail terminal strips for every field
wire, a 24 VAC transformer, and interposing relays for the supply damper actuators, in a structured-wiring
enclosure. The wiring diagram is taped inside the door.
<br clear="right">

This runs a house every day: 6 exhaust zones, a Daikin VE70220 ERV and an Ultra-Aire SD12 dehumidifier. The rest
of this document is the build guide: what it does, what to buy, how to wire it and how to set it up. Adapt it to
your equipment; everything specific to one house is in a single settings file (see "Make it yours").

> **Safety:** the controller switches 24 VAC damper power and dry contacts on HVAC equipment. Line-voltage work
> (equipment power, any interposing relay on 120 V) must follow your local code. Follow each manufacturer's
> installation instructions; nothing here overrides them.

## What it does

- **Exhaust zones.** Each bathroom, laundry or other wet room has an exhaust terminal with a motorized damper
  (American Aldes ZRT-2 recommended; its built-in CAR3 regulator lets a small, steady amount of air through
  when the damper is closed). A call from that room (humidistat, occupancy sensor, timer or the UI) opens its
  damper and runs the ERV. The damper stays open and the ERV keeps running for 5 minutes after the call ends.
- **Ventilation.** The ERV also runs on a ventilation call (a demand-controlled ventilation input or the UI),
  and on an automatic timer that makes sure the house gets a minimum number of minutes per hour. Exhaust runtime
  counts toward that minimum, because a balanced ERV brings in as much outdoor air as it exhausts. The minimum
  can be set directly or calculated from ASHRAE 62.2-2025 (floor area and bedrooms, optional blower-door
  infiltration credit and filtration credit).
- **Dehumidification.** The dehumidifier runs on a humidistat call, on house RH or dew point above a setpoint
  (from room sensors, optional), or from the UI. Its blower can run alone to mix air between rooms when the
  dew point spread between rooms is high.
- **Shared supply duct.** Three motorized dampers route the air:

  | Mode | ERV supply damper | ERV → dehumidifier mix damper | Dehumidifier supply damper |
  |---|---|---|---|
  | ERV only | open | closed | closed |
  | ERV and dehumidifier | closed | open | open |
  | Dehumidifier only | closed | closed | open |
  | Off | closed | closed | closed |

  With both running, the ERV's outdoor air goes into the dehumidifier's return and is dried before it reaches
  the house. On a mode change the dampers start moving at once. Equipment already running keeps running;
  equipment that is starting waits 30 s for its dampers (ERV and dehumidifier). The compressor has
  a 5-minute minimum off time and minimum run time.
- **Wired calls always win.** A call initiated from the UI only adds a call; it never cancels a wall control or
  humidistat. Manual demands end on their own after the time you pick.
- **Filters.** Each filter's life is tracked by the air volume through it, starting at 60 days. When you log a
  replacement and how dirty the old filter was, it learns the volume that filter takes to reach moderate soiling
  (the average of the last 6 logged changes). Once a day it recalculates the due date from the average airflow of the
  last 7 days.
- **UI.** A live diagram of the ducts, dampers and equipment with animated airflow, runtime history and charts,
  filter details, an activity log (who changed what) and light/dark mode. It works on a wall-mounted tablet, a
  computer and a phone (a one-column layout you scroll).

## Parts

| Part | Used for | Example |
|---|---|---|
| Raspberry Pi 4 (2 GB or more), power supply, 32 GB+ microSD | Runs everything | Raspberry Pi 4 Model B |
| 16-input card | Calls from humidistats, occupancy sensors, timers | Sequent Microsystems 16 Universal Inputs HAT |
| 16-relay card | Dampers and equipment calls | Sequent Microsystems Sixteen Relays HAT |
| ERV, balanced | Exhaust and outdoor air | Daikin VE70220 (similar: Fantech ATMO150E) |
| Whole-house dehumidifier with a fan-only input | Drying and mixing | Ultra-Aire SD12 (current: Ultra-Aire 205) |
| Exhaust terminals with motorized damper | One per exhaust zone | American Aldes ZRT-2 |
| Supply damper actuators, 24 VAC 3-wire (floating / on-off) | ERV supply, mix, dehumidifier supply | Belimo LMB24-3-T |
| Interposing relays, 24 VAC coil, with socket | One per supply damper, drives the actuator open or closed | Any SPDT/DPDT general-purpose relay with a 24 VAC coil |
| Per-room calls | Humidistats, occupancy sensors or time switches | Honeywell H6062A HumidiPRO, Wattstopper TS-400-24 |
| Filters | Outdoor air, exhaust air, dehumidifier return | MERV 13–16 cabinet filters |
| 24 VAC transformer | Damper and relay power | Sized for all exhaust dampers open plus the supply actuators running |

Optional: room temperature/humidity sensors (for the RH and dew point setpoints and mixing), for example
thermostats with remote room sensors, pushed in by Home Assistant.

## Default input and relay map

| Input | Meaning | Relay | Meaning |
|---|---|---|---|
| 1–6 | Exhaust call, zones 1–6 | 1–6 | Zone 1–6 exhaust damper |
| 7–8 | Spare zones | 7–8 | Spare zones |
| 9 | Exhaust all zones (for example a bathroom timer) | 9 | Dehumidifier compressor call |
| 10 | Ventilation call (DCV) | 10 | ERV high speed |
| 11 | Dehumidifier humidistat | 11 | ERV run |
| | | 12 | Dehumidifier supply damper |
| | | 13 | ERV supply damper |
| | | 14 | ERV → dehumidifier mix damper |
| | | 15 | Dehumidifier blower only |

**Wiring notes**
- This installation feeds each input from a 12 VDC loop: through the contact of an occupancy sensor, or through a
  small interposing relay for humidistats and 24 VAC timers, so only a clean 12 VDC signal reaches the card. Check
  the input card's manual for the input types it accepts.
- Exhaust dampers (ZRT-2) are power-open: the card's relay switches 24 VAC hot to the damper.
- Supply dampers use 3-wire actuators through an interposing relay, because 2-wire power-open dampers draw power the
  whole time they are held open and wore out. The card's relay output (the wire that used to hold the damper open)
  now energizes the interposing relay's coil. The interposing relay sends 24 VAC to the actuator's "open" terminal
  when energized and to its "close" terminal when not, so the actuator is always driven to one end and draws almost
  nothing once there. A dead controller drives the supply dampers closed. If 24 VAC is lost, they stay where they are.
  Wiring per relay (this build's socket numbering; check yours): coil 7 = 24 VAC common, coil 8 = card output;
  common 5 = 24 VAC hot; normally open 3 → actuator 3 (open); normally closed 1 → actuator 2 (close);
  actuator 1 = 24 VAC common. Set the actuator's rotation switch so terminal 3 opens the damper.
- Actuator stroke time matters: the Belimo LMB24-3-T takes 95 s for 90° (fixed). The controller waits 30 s before
  starting equipment, so a fan starts with its damper about a third open while the damper keeps opening. That is
  fine for the PSC blowers in this build. For other equipment, check the manufacturer's guidance, or use a faster
  actuator or a longer wait.
- Equipment calls (ERV run, dehumidifier) are dry contacts on the equipment's own control terminals. Check each
  unit's manual for which terminals start it and at what speed. On the VE70220 a contact across G–R on the REMOTE
  or TIMER block is a ventilation call; low speed on call needs the unit in continuous mode and its power switched.
- Keep the Pi and the relay card's 24 VAC wiring physically separate from line voltage.

## Software setup

1. **Raspberry Pi OS.** Flash Raspberry Pi OS (64-bit Lite is enough) with Raspberry Pi Imager. Set a user,
   turn on SSH with a key, and give the Pi a fixed address on your network. Turn on I2C
   (`sudo raspi-config` → Interface Options → I2C); the Sequent cards use it.
2. **Stack the cards** on the Pi and set their stack-level jumpers to match the flows: input card level 1, relay
   card level 0. Check each with the vendor's command-line tool.
3. **Node-RED.** Install it with the official script (`bash <(curl -sL https://github.com/node-red/linux-installers/releases/latest/download/update-nodejs-and-nodered-deb)`),
   enable it as a service (`sudo systemctl enable --now nodered`) and set an editor login in `~/.node-red/settings.js`.
4. **Add-on nodes.** In `~/.node-red`, install the packages listed in `node-red/packages.txt` (the Sequent
   card nodes and uibuilder are the important ones).
5. **Relay driver fix.** Version 1.0.0 of the relay-card node can lose a relay change when two relays switch at
   the same moment. Copy `pi/patches/16relind.js` over the installed driver file and restart Node-RED.
6. **Flows.** Import `node-red/flows.json` (Node-RED menu → Import), check the card nodes point at your stack levels,
   and deploy.
7. **Web UI.** Copy the files in `ui/` to
   the uibuilder folder for the `iaq` instance (`~/.node-red/uibuilder/iaq/src/`, or under the project folder if
   you use Node-RED projects). Open `http://<pi-address>:1880/iaq/`. Add `?demo` to try it with simulated data.
8. **Data folder.** The controller keeps its settings, filter records and history in `~/.node-red/iaq/`. Back it
   up; it is the only part you can't rebuild from this repository.

## Optional: room sensor data

Room averages come in by HTTP: `POST /iaqapi/sensors` with header `Authorization: Bearer <token>` and a JSON
body `{"t": avg °F, "rh": avg %, "spread": dew point spread °F, "rooms": ["names"]}`, once a minute. Put the token
in `~/.node-red/iaq/sensor-token` on the Pi. Home Assistant can send this with a `rest_command` and an automation.
Without it, the humidistat and manual calls still work; the RH and dew point setpoints and mixing don't.

## Optional: Home Assistant integration

`custom_components/iaq_controller/` adds the controller to Home Assistant as one device. Every 10 seconds it reads:
- mode, house readings and filter life
- equipment running, zone dampers and wired calls
- Pi health (CPU temperature, storage, under-voltage)

It also gives you:
- **Switches** for a manual call on each zone, exhaust all, ventilate, dehumidify and blower only. A switch calls for
  the "Call length" minutes; turning it off cancels.
- **Switches and numbers** for the RH and dew point controls and their setpoints One of RH or dew point control must stay on; Home Assistant refuses to turn off the last one.
- **Services** `iaq_controller.manual_call` and `iaq_controller.cancel_call` for automations.

Home Assistant follows the same rules as the UI: a call only adds demand and always ends on the controller's clock,
and a wired call can't be cancelled. If Home Assistant is down, the controller doesn't notice.

1. Make the token file on the Pi if you don't have one yet (the same one the room sensor push uses):
   `openssl rand -hex 24 > ~/.node-red/iaq/sensor-token`.
2. Copy `custom_components/iaq_controller/` into Home Assistant's `/config/custom_components/` (or add this repository
   in HACS as a custom integration repository), then restart Home Assistant.
3. Settings → Devices & services → Add integration → IAQ Controller. Enter the Pi's address, port 1880 and the token.

## Optional: monitoring

`GET /iaqapi/metrics` on the Pi serves Prometheus metrics: every relay and input with how long it's been on, what the
logic wants each relay to be, house readings and setpoints, filter days left, Pi temperature, power flags and a storage
write test. No token; it only reads. Scrape it with `metrics_path: /iaqapi/metrics` and target `<pi-address>:1880`.
Useful alerts:
- the controller not answering
- the control loop stalled (`iaq_snapshot_age_seconds > 60`)
- a relay not following the logic (`iaq_relay_expected != iaq_relay_on` for 5 minutes)
- storage failing (`iaq_storage_write_ok == 0`)
- room data stale (`iaq_sensor_age_seconds > 900`)
- humidity over setpoint for hours
- a wired call stuck on for hours (`iaq_input_on_seconds`)
- a filter due (`iaq_filter_days_left < 3`)

## Make it yours

Everything specific to a house is in one file, `ui/site.js`. Edit it, copy it to the Pi's uibuilder `src` folder
with the other UI files, and reload. Node-RED picks it up within a minute.

| Setting | What it is |
|---|---|
| `zones` | Zone names, in input/relay order. The count sets how many zones the UI shows (up to 6). |
| `showerZones` | Zone numbers with a bigger duct (they get a larger share of the ERV airflow in the diagram). |
| `cfm` | ERV and dehumidifier airflow, and the zone weights (closed, open, open shower). Estimates for the diagram and filter life. |
| `allZonesLabel` | What the input 9 "all zones" timer is called. |
| `twoSpeedErv` | `true` once the ERV is wired for low speed on relay 11 (see the wiring notes). |
| `filtrationDefaults` | First-time defaults for the ASHRAE 62.2 filtration credit (air handler tons, CFM per ton). |
| `filters` | Each filter's name, cabinet, media, MERV, size and location. |

The settings block must stay strict JSON (double quotes, no trailing commas), because Node-RED reads it too.
Data files go under `~/.node-red/iaq/` in the home folder of the user Node-RED runs as; nothing to edit.
The zone names in the Node-RED flows themselves (node labels) are cosmetic; rename them in the editor if you like.

## First use

- Open the UI and check every zone, damper and unit against the real equipment: call each zone from its wall
  control and watch its damper and the ERV.
- **Settings → Dehumidification:** turn on the RH and/or dew point calls and set the setpoints (needs room data).
- **Settings → Ventilation:** set the minimum minutes per hour, or enter floor area and bedrooms to use ASHRAE 62.2.
- **Settings → Display:** name each device you use so the Activity log shows who changed what.
- **Filters:** log a replacement on each filter when you install fresh media, so its life starts counting.

## Using the UI

| You see | It means |
|---|---|
| Thin blue outline (pulses when the UI loads) | Click it for an action |
| White button with **›** | Opens details |
| Dashed gray circle | Hover (or tap) for an explanation |
| Blue lamp, solid blue wire | Calling |
| Teal damper bar, teal outline on a unit | Damper open / unit running |
| Moving dots in a duct | Air flowing (the CFM label is an estimate) |
| Brighter amber dots and a tinted duct | That exhaust zone is calling or in its run-on |
| Amber or red filter life | 14 days or less / overdue |

Clicking a zone, its damper, ALL, Exhaust, Ventilate, the ERV fan, the compressor or the blower starts a manual
demand for a time you pick. The Trends tab has runtime, starts and charts for each zone and unit. The Activity tab
lists manual demands, settings changes, filter records, deploys and every wired call.

## License

MIT (see `LICENSE`). Fonts: IBM Plex Sans, SIL Open Font License (`ui/fonts/`).
