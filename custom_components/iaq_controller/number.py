"""Numbers: RH and dew point setpoints/deadbands (sent to the controller, which clamps them) and the
length of calls started from Home Assistant (kept in Home Assistant)."""
from __future__ import annotations

from homeassistant.components.number import NumberDeviceClass, NumberMode, RestoreNumber, NumberEntity
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfTemperature, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DEFAULT_CALL_MINUTES
from .entity import IAQEntity


class IAQSetpoint(IAQEntity, NumberEntity):
    _attr_mode = NumberMode.BOX
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coord, group, field, name, lo, hi, step, unit, dc=None) -> None:
        super().__init__(coord, f"{group}_{field}", name)
        self._g, self._f = group, field
        self._attr_native_min_value, self._attr_native_max_value, self._attr_native_step = lo, hi, step
        self._attr_native_unit_of_measurement, self._attr_device_class = unit, dc

    @property
    def native_value(self):
        return ((self.d.get("settings") or {}).get(self._g) or {}).get(self._f)

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.send({"cmd": "settings", self._g: {self._f: value}})


class IAQCallLength(IAQEntity, RestoreNumber):
    _attr_mode = NumberMode.BOX
    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value, _attr_native_max_value, _attr_native_step = 1, 1440, 1
    _attr_native_unit_of_measurement = UnitOfTime.MINUTES
    _attr_icon = "mdi:timer-outline"

    def __init__(self, coord) -> None:
        super().__init__(coord, "call_minutes", "Call length")
        self._attr_native_value = DEFAULT_CALL_MINUTES
        coord.call_minutes = DEFAULT_CALL_MINUTES

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if (last := await self.async_get_last_number_data()) and last.native_value:
            self._attr_native_value = last.native_value
            self.coordinator.call_minutes = int(last.native_value)

    async def async_set_native_value(self, value: float) -> None:
        self._attr_native_value = value
        self.coordinator.call_minutes = int(value)
        self.async_write_ha_state()


async def async_setup_entry(hass: HomeAssistant, entry, add: AddEntitiesCallback) -> None:
    c = entry.runtime_data
    F, T = UnitOfTemperature.FAHRENHEIT, NumberDeviceClass.TEMPERATURE
    add([
        IAQSetpoint(c, "rh", "sp", "Humidity setpoint", 30, 70, 1, PERCENTAGE, NumberDeviceClass.HUMIDITY),
        IAQSetpoint(c, "rh", "db", "Humidity deadband", 1, 10, 0.5, PERCENTAGE),
        IAQSetpoint(c, "dp", "sp", "Dew point setpoint", 35, 70, 0.5, F, T),
        IAQSetpoint(c, "dp", "db", "Dew point deadband", 0.5, 5, 0.5, "°F"),
        IAQCallLength(c),
    ])
