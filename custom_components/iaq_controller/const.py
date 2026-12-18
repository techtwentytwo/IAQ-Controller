"""Constants for the IAQ Controller integration."""
DOMAIN = "iaq_controller"
DEFAULT_PORT = 1880
SCAN_SECONDS = 10
CONF_TOKEN = "token"
DEFAULT_CALL_MINUTES = 30

# Manual-call targets the controller accepts (z1..z6 are added per site zone count).
EXTRA_TARGETS = {
    "exh": "Exhaust all zones",
    "vent": "Ventilate",
    "comp": "Dehumidify",
    "blower": "Dehumidifier blower only",
}
RELAY_NAMES = {
    "erv": "ERV",
    "vent": "ERV high speed",
    "dehum": "Dehumidifier compressor",
    "blower": "Dehumidifier blower",
}
FILTER_DEFAULT_NAMES = {"oa": "Outdoor air", "ea": "Exhaust air", "dh": "Dehum return"}
