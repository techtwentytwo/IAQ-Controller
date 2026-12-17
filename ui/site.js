// IAQ Controller SITE SETTINGS: the one file to edit for your house.
// Used by the web UI (loaded before every screen) and by the Node-RED function nodes (the "IAQ state" node
// reads this file every minute and shares it). Keep the settings block below as strict JSON
// (double quotes, no trailing commas, no comments inside), because Node-RED parses it as JSON.
// Lives in the uibuilder src folder (deployed with the other UI files). After editing: copy it to the Pi; the UI picks it
// up on reload, Node-RED within a minute. Number of zones = length of "zones" (max 6: the arbiter drives relays 1-6).
window.SITE = {
  "zones": ["Bath 1", "Laundry", "Bath 2", "Bath 3", "Bath 4", "Shower"],
  "showerZones": [6],
  "cfm": { "erv": 180, "dehum": 400, "zoneClosed": 1, "zoneOpen": 1.92, "zoneOpenShower": 2.5 },
  "allZonesLabel": "All-zones timer",
  "equipment": { "erv": "Daikin VE70220", "dehumidifier": "Ultra-Aire SD12", "humidistat": "Main humidistat", "humidistatShort": "Main RH", "roomSensors": "ecobee" },
  "twoSpeedErv": false,
  "filtrationDefaults": { "tons": 6.25, "cfmPerTon": 350 },
  "filters": {
    "oa": { "name": "Outdoor air", "cabinet": "Aprilaire 1410", "media": "Aprilaire 416", "merv": 16, "size": "16x25x4", "where": "Outdoor air duct, before the ERV" },
    "ea": { "name": "Exhaust air", "cabinet": "Aprilaire 1410", "media": "Aprilaire 413", "merv": 13, "size": "16x25x4", "where": "Exhaust air upstream of the ERV (keeps the core clean)" },
    "dh": { "name": "Dehum return", "cabinet": "Aprilaire 1210", "media": "Aprilaire 216", "merv": 16, "size": "20x25x4", "where": "Dehumidifier return plenum, house air only (ERV air is already filtered)" }
  }
};
