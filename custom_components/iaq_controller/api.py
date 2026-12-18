"""Small HTTP client for the controller's /iaqapi endpoints (Node-RED on the Pi)."""
from __future__ import annotations

import asyncio
from typing import Any

import aiohttp


class IAQAuthError(Exception):
    """Token rejected."""


class IAQConnectionError(Exception):
    """Controller not reachable or not answering."""


class IAQApi:
    def __init__(self, session: aiohttp.ClientSession, host: str, port: int, token: str) -> None:
        self._s = session
        self._base = f"http://{host}:{port}/iaqapi"
        self._hdr = {"Authorization": f"Bearer {token}"}

    async def _req(self, method: str, path: str, body: dict | None = None) -> dict[str, Any]:
        try:
            async with asyncio.timeout(10):
                async with self._s.request(method, self._base + path, json=body, headers=self._hdr) as r:
                    if r.status == 401:
                        raise IAQAuthError
                    data = await r.json(content_type=None)
                    if r.status != 200 or not data.get("ok"):
                        raise IAQConnectionError(f"{path}: HTTP {r.status} {data.get('error', '')}")
                    return data
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            raise IAQConnectionError(f"{path}: {err}") from err

    async def status(self) -> dict[str, Any]:
        return await self._req("GET", "/status")

    async def command(self, body: dict[str, Any]) -> None:
        await self._req("POST", "/command", body)
