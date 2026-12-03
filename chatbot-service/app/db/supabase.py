import base64
import hashlib
import json
import threading
import time
from typing import Any

from supabase import Client, create_client
from app.core.config import get_settings

_thread_local = threading.local()
_auth_cache_lock = threading.Lock()
_auth_cache: dict[str, tuple[float, Any]] = {}
_auth_inflight: dict[str, threading.Event] = {}
_AUTH_CACHE_TTL_SECONDS = 60.0
_AUTH_CACHE_MAX_ENTRIES = 256


def _extract_jwt_exp(token: str) -> float | None:
    """Best-effort unverified read of JWT `exp` purely to bound positive cache TTL."""
    try:
        parts = token.split(".")
        if len(parts) < 2:
            return None
        payload_b64 = parts[1] + "=" * (-len(parts[1]) % 4)
        payload = json.loads(base64.urlsafe_b64decode(payload_b64.encode("ascii")).decode("utf-8"))
        exp = payload.get("exp")
        return float(exp) if exp is not None else None
    except Exception:
        return None


def get_supabase_client(access_token: str | None = None) -> Client:
    """
    Returns a Supabase client configured with the project URL and anonymous key.
    Reuses a per-thread client when no per-request access_token header is mutated.
    """
    settings = get_settings()
    url = settings.effective_supabase_url
    key = settings.effective_supabase_anon_key

    if access_token:
        client = create_client(url, key)
        client.postgrest.auth(access_token)
        return client

    client = getattr(_thread_local, "anon_client", None)
    if client is None:
        client = create_client(url, key)
        _thread_local.anon_client = client
    return client


def get_supabase_admin_client() -> Client:
    """
    Reuses a per-worker-thread Supabase administrative client so HTTP/TLS
    connections persist across queries instead of constructing a fresh client each call.
    """
    client = getattr(_thread_local, "admin_client", None)
    if client is None:
        settings = get_settings()
        url = settings.effective_supabase_url
        key = settings.supabase_service_role_key or settings.effective_supabase_anon_key
        client = create_client(url, key)
        _thread_local.admin_client = client
    return client


def get_verified_user(token: str) -> Any:
    """
    Verifies a Supabase JWT via `auth.get_user(token)` with short TTL caching
    and in-flight singleflight deduplication across parallel dashboard requests.
    """
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = time.monotonic()

    with _auth_cache_lock:
        cached = _auth_cache.get(token_hash)
        if cached and cached[0] > now:
            return cached[1]
        inflight = _auth_inflight.get(token_hash)
        is_owner = inflight is None
        if is_owner:
            inflight = threading.Event()
            _auth_inflight[token_hash] = inflight

    if not is_owner:
        inflight.wait(timeout=15.0)
        with _auth_cache_lock:
            cached = _auth_cache.get(token_hash)
            if cached and cached[0] > time.monotonic():
                return cached[1]

    try:
        client = get_supabase_client()
        user_response = client.auth.get_user(token)
        user = user_response.user if user_response and user_response.user else None
        if user is not None:
            ttl = _AUTH_CACHE_TTL_SECONDS
            exp = _extract_jwt_exp(token)
            if exp is not None:
                remaining = exp - time.time()
                ttl = 0.0 if remaining <= 0 else min(ttl, remaining)
            if ttl > 0:
                with _auth_cache_lock:
                    if len(_auth_cache) >= _AUTH_CACHE_MAX_ENTRIES:
                        expired = [k for k, (t_exp, _) in _auth_cache.items() if t_exp <= now]
                        for k in expired:
                            _auth_cache.pop(k, None)
                        if len(_auth_cache) >= _AUTH_CACHE_MAX_ENTRIES:
                            _auth_cache.clear()
                    _auth_cache[token_hash] = (time.monotonic() + ttl, user)
        return user
    finally:
        if is_owner:
            with _auth_cache_lock:
                ev = _auth_inflight.pop(token_hash, None)
                if ev:
                    ev.set()
