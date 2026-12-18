"""Polls the controller every few seconds and shares the snapshot with all entities."""
from __future__ import annotations

import asyncio
from datetime import timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed, HomeAssistantError
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import IAQApi, IAQAuthError, IAQConnectionError
from .const import DOMAIN, SCAN_SECONDS

_LOGGER = logging.getLogger(__name__)


class IAQCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, api: IAQApi) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=timedelta(seconds=SCAN_SECONDS))
        self.api = api

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            return await self.api.status()
        except IAQAuthError as err:
            raise ConfigEntryAuthFailed("Token rejected by the controller") from err
        except IAQConnectionError as err:
            raise UpdateFailed(str(err)) from err

    async def send(self, body: dict[str, Any]) -> None:
        """Send a command, then refresh so the UI shows the result right away."""
        try:
            await self.api.command(body)
        except IAQAuthError as err:
            raise HomeAssistantError("The controller rejected the token") from err
        except IAQConnectionError as err:
            raise HomeAssistantError(f"Controller did not accept the command: {err}") from err
        await asyncio.sleep(1.5)   # the controller's state updates once a second
        await self.async_refresh()

    # helpers used by the platforms
    @property
    def zone_names(self) -> list[str]:
        z = (self.data or {}).get("site", {}).get("zones") or []
        return [str(n) for n in z] or [f"Zone {i}" for i in range(1, 7)]
