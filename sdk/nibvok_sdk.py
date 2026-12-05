
"""NIBVOK SDK - pip install nibvok-sdk.

Usage:
    from nibvok_sdk import NibvokGateway
    gw = NibvokGateway("http://localhost:8083")
    result = gw.classify("read_file", {"path": "/patients.csv"})
"""
import json, logging, os
from dataclasses import dataclass
from typing import Optional

try:
    import httpx
    _HTTPX = True
except ImportError:
    import urllib.request, urllib.error
    _HTTPX = False

log = logging.getLogger("nibvok_sdk")

@dataclass
class Verdict:
    verdict: str  # "ALLOW" | "CONFIRM" | "DENY"
    score: int
    reason: str
    audit_id: Optional[str] = None

class NibvokGateway:
    """Client for the NIBVOK AI Governance Gateway."""

    def __init__(self, endpoint: str = None, api_key: str = None, timeout: int = 10):
        self.endpoint = (endpoint or os.environ.get("NIBVOK_GATEWAY", "http://localhost:8083")).rstrip("/")
        self.api_key = api_key or os.environ.get("NIBVOK_API_KEY")
        self.timeout = timeout
        self._fallback_deny = os.environ.get("NIBVOK_FALLBACK", "DENY").upper()

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json", "User-Agent": "nibvok-sdk/1.0"}
        if self.api_key:
            h["Authorization"] = f"Bearer {self.api_key}"
        return h

    def _req(self, method: str, path: str, body: dict = None) -> dict:
        url = self.endpoint + path
        data = json.dumps(body).encode() if body else None
        try:
            if _HTTPX:
                with httpx.Client(timeout=self.timeout) as cl:
                    resp = cl.request(method, url, headers=self._headers(), content=data)
                    return resp.json()
            req = urllib.request.Request(url, data=data, headers=self._headers(), method=method)
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return json.loads(resp.read())
        except Exception as e:
            log.error("Gateway unreachable: %s", e)
            return {"verdict": self._fallback_deny, "score": 0, "reason": f"Gateway unreachable (fail-closed): {e}"}

    def classify(self, tool: str, args: dict = None, agent_role: str = None, context: dict = None) -> Verdict:
        body = {"tool": tool, "args": args or {}}
        if agent_role: body["agent_role"] = agent_role
        if context: body["context"] = context
        r = self._req("POST", "/v1/classify", body)
        return Verdict(verdict=r.get("verdict", "DENY"), score=r.get("score", 0),
                       reason=r.get("reason", "No reason"), audit_id=r.get("audit_id"))

    def health(self) -> dict:
        return self._req("GET", "/v1/health")

    def metrics(self) -> dict:
        return self._req("GET", "/v1/metrics")

    def audit_log(self, since: str = None, limit: int = 100) -> dict:
        params = f"?limit={limit}" + (f"&since={since}" if since else "")
        return self._req("GET", f"/v1/audit{params}")

__all__ = ["NibvokGateway", "Verdict"]
