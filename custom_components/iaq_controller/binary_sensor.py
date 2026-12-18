"""Binary sensors: equipment running, dampers open, wired calls, and controller problems."""
from __future__ import annotations

import time
from typing import Any, Callable

from homeassistant.components.binary_sensor import BinarySensorDeviceClass as DC, BinarySensorEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import RELAY_NAMES
from .entity import IAQEntity

STALE_S = 15 * 60


class IAQBinary(IAQEntity, BinarySensorEntity):
    def __init__(self, coord, key, name, fn: Callable[[dict], Any], dc=None, cat=None, attrs=None) -> None:
        super().__init__(coord, key, name)
        self._fn, self._attrs = fn, attrs
        self._attr_device_class, self._attr_entity_category = dc, cat

    @property
    def is_on(self):
        try:
            v = self._fn(self.d)
        except (KeyError, TypeError):
            return None
        return None if v is None else bool(v)

    @property
    def extra_state_attributes(self):
        try:
            return self._attrs(self.d) if self._attrs else None
        except (KeyError, TypeError):
            return None


def _on(group: str, k: str):
    return lambda d: (d[group].get(k) or {}).get("on")


def _stale(d) -> bool:
    s = d.get("sensors")
    return not s or time.time() * 1000 - s.get("ts", 0) > STALE_S * 1000


async def async_setup_entry(hass: HomeAssistant, entry, add: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    d0, zones = c.data, c.zone_names
    eq = (d0.get("site") or {}).get("equipment") or {}
    D = EntityCategory.DIAGNOSTIC
    ents = []
    for k, nm in RELAY_NAMES.items():
        if k == "vent" and not (d0.get("site") or {}).get("twoSpeedErv"):
            continue
        ents.append(IAQBinary(c, f"run_{k}", nm + " running", _on("relays", k), DC.RUNNING))
    for i, z in enumerate(zones, 1):
        ents.append(IAQBinary(c, f"damper_z{i}", f"{z} exhaust damper", _on("relays", f"zrt{i}"), DC.OPENING))
        ents.append(IAQBinary(c, f"wired_z{i}", f"{z} wired call", _on("inputs", f"z{i}"), None))
    ents += [
        IAQBinary(c, "wired_all", ((d0.get("site") or {}).get("allZonesLabel") or "All-zones timer") + " wired call", _on("inputs", "all")),
        IAQBinary(c, "wired_dehum", (eq.get("humidistat") or "Humidistat") + " wired call", _on("inputs", "dehum")),
        IAQBinary(c, "wired_dcv", "Ventilation input wired call", _on("inputs", "dcv")),
        IAQBinary(c, "minvent_timer", "Minimum ventilation timer", _on("inputs", "minvent")),
        IAQBinary(c, "call_rh", "Humidity call", lambda d: d["calls"].get("rh")),
        IAQBinary(c, "call_dp", "Dew point call", lambda d: d["calls"].get("dp")),
        IAQBinary(c, "call_mix", "Mixing call", lambda d: d["calls"].get("mix")),
        IAQBinary(c, "lockout", "Damper repositioning", lambda d: d["lockout"], None, D),
        IAQBinary(c, "room_data_stale", "Room data stale", _stale, DC.PROBLEM, D,
                  lambda d: {"note": "No room sensor data from Home Assistant for 15+ min; RH and dew point calls are off until it returns."}),
        IAQBinary(c, "storage_problem", "Storage problem", lambda d: d["health"].get("storageOk") is False, DC.PROBLEM, D,
                  lambda d: {"error": d["health"].get("storageErr")}),
        IAQBinary(c, "undervoltage", "Under-voltage", lambda d: d["health"].get("underVoltageNow"), DC.PROBLEM, D,
                  lambda d: {"since_boot": d["health"].get("underVoltageSinceBoot")}),
    ]
    add(ents)
