"""IAQ Controller: ERV, dehumidifier and exhaust-zone controller (Node-RED on a Raspberry Pi).

Home Assistant is a parallel control surface. The controller keeps running on its own logic without it.
Calls from Home Assistant only ADD demand and always end on the controller's clock; Home Assistant can't
cancel a wired call (wall control, humidistat).
"""
from __future__ import annotations

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST, CONF_PORT, Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

from .api import IAQApi
from .const import CONF_TOKEN, DOMAIN
from .coordinator import IAQCoordinator

PLATFORMS = [Platform.BINARY_SENSOR, Platform.NUMBER, Platform.SENSOR, Platform.SWITCH]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
TARGETS = ["z1", "z2", "z3", "z4", "z5", "z6", "exh", "vent", "comp", "blower"]

type IAQConfigEntry = ConfigEntry[IAQCoordinator]


def _coord(hass: HomeAssistant) -> IAQCoordinator:
    for e in hass.config_entries.async_loaded_entries(DOMAIN):
        return e.runtime_data
    raise ServiceValidationError("No IAQ Controller is set up")


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    async def manual_call(call: ServiceCall) -> None:
        await _coord(hass).send({"cmd": "manual", "target": call.data["target"], "minutes": call.data["minutes"]})

    async def cancel_call(call: ServiceCall) -> None:
        await _coord(hass).send({"cmd": "cancel", "target": call.data["target"]})

    hass.services.async_register(DOMAIN, "manual_call", manual_call, schema=vol.Schema({
        vol.Required("target"): vol.In(TARGETS),
        vol.Required("minutes"): vol.All(vol.Coerce(int), vol.Range(min=1, max=1440)),
    }))
    hass.services.async_register(DOMAIN, "cancel_call", cancel_call, schema=vol.Schema({
        vol.Required("target"): vol.In(TARGETS),
    }))
    return True


async def async_setup_entry(hass: HomeAssistant, entry: IAQConfigEntry) -> bool:
    api = IAQApi(async_get_clientsession(hass), entry.data[CONF_HOST], entry.data[CONF_PORT], entry.data[CONF_TOKEN])
    coord = IAQCoordinator(hass, entry, api)
    await coord.async_config_entry_first_refresh()
    entry.runtime_data = coord
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: IAQConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
