"""Sensors: mode, house readings (pushed to the controller by Home Assistant), ventilation, filters, Pi health."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Callable

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfTemperature, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import FILTER_DEFAULT_NAMES
from .entity import IAQEntity

MODES = ["Off", "ERV", "Dehum", "ERV-Dehum"]


def _ts(ms: Any) -> datetime | None:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc) if isinstance(ms, (int, float)) else None


class IAQSensor(IAQEntity, SensorEntity):
    def __init__(self, coord, key, name, fn: Callable[[dict], Any], attrs: Callable[[dict], dict] | None = None, **kw) -> None:
        super().__init__(coord, key, name)
        self._fn, self._attrs = fn, attrs
        for k, v in kw.items():
            setattr(self, "_attr_" + k, v)

    @property
    def native_value(self):
        try:
            return self._fn(self.d)
        except (KeyError, TypeError):
            return None

    @property
    def extra_state_attributes(self):
        if not self._attrs:
            return None
        try:
            return self._attrs(self.d)
        except (KeyError, TypeError):
            return None


async def async_setup_entry(hass: HomeAssistant, entry, add: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    F, M = UnitOfTemperature.FAHRENHEIT, SensorStateClass.MEASUREMENT
    sen = lambda d: d["sensors"] or {}
    ents = [
        IAQSensor(c, "mode", "Mode", lambda d: d["mode"] if d["mode"] in MODES else None,
                  device_class=SensorDeviceClass.ENUM, options=MODES, icon="mdi:hvac"),
        IAQSensor(c, "house_temp", "House temperature", lambda d: sen(d).get("t"), device_class=SensorDeviceClass.TEMPERATURE,
                  native_unit_of_measurement=F, state_class=M),
        IAQSensor(c, "house_rh", "House humidity", lambda d: sen(d).get("rh"), device_class=SensorDeviceClass.HUMIDITY,
                  native_unit_of_measurement=PERCENTAGE, state_class=M),
        IAQSensor(c, "house_dp", "House dew point", lambda d: sen(d).get("dp"), device_class=SensorDeviceClass.TEMPERATURE,
                  native_unit_of_measurement=F, state_class=M),
        IAQSensor(c, "dp_spread", "Dew point spread", lambda d: sen(d).get("spread"), native_unit_of_measurement="°F",
                  state_class=M, icon="mdi:arrow-expand-vertical", suggested_display_precision=1),
        IAQSensor(c, "room_data_at", "Room data received", lambda d: _ts(sen(d).get("ts")), device_class=SensorDeviceClass.TIMESTAMP,
                  entity_category=EntityCategory.DIAGNOSTIC),
        IAQSensor(c, "minvent", "Minimum ventilation", lambda d: d["minVentMin"], native_unit_of_measurement="min/h",
                  icon="mdi:fan-clock"),
        IAQSensor(c, "vent_this_hour", "Ventilation this hour", lambda d: round((d["ventAccum"] or 0) / 60, 1),
                  native_unit_of_measurement=UnitOfTime.MINUTES, icon="mdi:fan", state_class=M),
        IAQSensor(c, "open_zones", "Open exhaust zones", lambda d: d["openZones"], icon="mdi:valve-open", state_class=M),
        IAQSensor(c, "pi_temp", "CPU temperature", lambda d: d["health"].get("tempC"),
                  device_class=SensorDeviceClass.TEMPERATURE, native_unit_of_measurement=UnitOfTemperature.CELSIUS,
                  state_class=M, entity_category=EntityCategory.DIAGNOSTIC),
    ]
    for fid in (c.data.get("filters") or {}):
        nm = (c.data["filters"][fid] or {}).get("name") or FILTER_DEFAULT_NAMES.get(fid, fid)
        ents.append(IAQSensor(
            c, f"filter_{fid}", f"{nm} filter life", (lambda d, f=fid: d["filters"][f]["remaining"]),
            (lambda d, f=fid: {"due": _ts(d["filters"][f]["dueAt"]), "installed": _ts(d["filters"][f]["since"]),
                               "media": d["filters"][f].get("media"), "merv": d["filters"][f].get("merv"),
                               "size": d["filters"][f].get("size"), "estimate": d["filters"][f].get("basis")}),
            native_unit_of_measurement=UnitOfTime.DAYS, icon="mdi:air-filter", suggested_display_precision=0))
    add(ents)
