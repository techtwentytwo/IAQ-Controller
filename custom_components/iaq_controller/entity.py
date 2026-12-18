"""Base entity: one device per controller, data from the coordinator."""
from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import IAQCoordinator


class IAQEntity(CoordinatorEntity[IAQCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coord: IAQCoordinator, key: str, name: str | None) -> None:
        super().__init__(coord)
        eid = coord.config_entry.entry_id
        self._key = key
        self._attr_unique_id = f"{eid}_{key}"
        self._attr_name = name
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, eid)},
            name="IAQ Controller",
            manufacturer="IAQ Controller (open source)",
            model="Raspberry Pi + Node-RED",
            configuration_url=f"http://{coord.config_entry.data['host']}:{coord.config_entry.data['port']}/iaq/",
        )

    @property
    def d(self) -> dict:
        return self.coordinator.data or {}
