"""Set up from the UI: controller address and the API token."""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.const import CONF_HOST, CONF_PORT
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import IAQApi, IAQAuthError, IAQConnectionError
from .const import CONF_TOKEN, DEFAULT_PORT, DOMAIN


class IAQConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def _check(self, host: str, port: int, token: str) -> str | None:
        try:
            await IAQApi(async_get_clientsession(self.hass), host, port, token).status()
        except IAQAuthError:
            return "invalid_auth"
        except IAQConnectionError:
            return "cannot_connect"
        return None

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            await self.async_set_unique_id(f"{user_input[CONF_HOST]}:{user_input[CONF_PORT]}")
            self._abort_if_unique_id_configured()
            if not (err := await self._check(user_input[CONF_HOST], user_input[CONF_PORT], user_input[CONF_TOKEN])):
                return self.async_create_entry(title="IAQ Controller", data=user_input)
            errors["base"] = err
        schema = vol.Schema({
            vol.Required(CONF_HOST, default=(user_input or {}).get(CONF_HOST, "")): str,
            vol.Required(CONF_PORT, default=DEFAULT_PORT): int,
            vol.Required(CONF_TOKEN): str,
        })
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            if not (err := await self._check(entry.data[CONF_HOST], entry.data[CONF_PORT], user_input[CONF_TOKEN])):
                return self.async_update_reload_and_abort(entry, data_updates={CONF_TOKEN: user_input[CONF_TOKEN]})
            errors["base"] = err
        return self.async_show_form(step_id="reauth_confirm", data_schema=vol.Schema({vol.Required(CONF_TOKEN): str}), errors=errors)
