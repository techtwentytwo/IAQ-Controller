"""Switches.
Manual calls: on = call for the "Call length" minutes, off = cancel the manual call. Manual calls are shared with the
controller's own UI (either can cancel one); a wired call keeps running whatever Home Assistant does.
Control settings: RH call, dew point call, mixing. RH and dew point can't both be off (the controller enforces it too).
"""
from __future__ import annotations

from datetime import datetime, timezone

from homeassistant.components.switch import SwitchEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DEFAULT_CALL_MINUTES, EXTRA_TARGETS
from .entity import IAQEntity


class IAQCallSwitch(IAQEntity, SwitchEntity):
    def __init__(self, coord, target: str, name: str) -> None:
        super().__init__(coord, f"call_{target}", name)
        self._t = target
        self._attr_icon = "mdi:gesture-tap-button"

    @property
    def is_on(self) -> bool:
        m = (self.d.get("manual") or {}).get(self._t)
        return bool(m and m.get("until", 0) > self.d.get("now", 0))

    @property
    def extra_state_attributes(self):
        m = (self.d.get("manual") or {}).get(self._t)
        if not m:
            return None
        return {"ends": datetime.fromtimestamp(m["until"] / 1000, tz=timezone.utc), "minutes": m.get("minutes")}

    async def async_turn_on(self, **kw) -> None:
        minutes = getattr(self.coordinator, "call_minutes", DEFAULT_CALL_MINUTES)
        await self.coordinator.send({"cmd": "manual", "target": self._t, "minutes": int(minutes)})

    async def async_turn_off(self, **kw) -> None:
        await self.coordinator.send({"cmd": "cancel", "target": self._t})


class IAQSettingSwitch(IAQEntity, SwitchEntity):
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coord, group: str, name: str, icon: str) -> None:
        super().__init__(coord, f"{group}_on", name)
        self._g = group
        self._attr_icon = icon

    @property
    def is_on(self):
        g = (self.d.get("settings") or {}).get(self._g)
        return None if g is None else bool(g.get("on"))

    async def async_turn_on(self, **kw) -> None:
        await self.coordinator.send({"cmd": "settings", self._g: {"on": True}})

    async def async_turn_off(self, **kw) -> None:
        other = {"rh": "dp", "dp": "rh"}.get(self._g)
        if other and not ((self.coordinator.data or {}).get("settings", {}).get(other, {}).get("on")):
            raise HomeAssistantError("Humidity control and dew point control can't both be off. Turn the other one on first.")
        await self.coordinator.send({"cmd": "settings", self._g: {"on": False}})


async def async_setup_entry(hass: HomeAssistant, entry, add: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    ents: list = [IAQCallSwitch(c, f"z{i}", f"Call {z}") for i, z in enumerate(c.zone_names, 1)]
    ents += [IAQCallSwitch(c, t, f"Call {nm.lower()}" if t != "comp" else "Call dehumidify") for t, nm in EXTRA_TARGETS.items()]
    ents += [
        IAQSettingSwitch(c, "rh", "Humidity control", "mdi:water-percent"),
        IAQSettingSwitch(c, "dp", "Dew point control", "mdi:thermometer-water"),
        IAQSettingSwitch(c, "mix", "Mixing", "mdi:fan-auto"),
    ]
    add(ents)
