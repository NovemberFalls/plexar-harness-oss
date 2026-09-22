"""Plexar Harness stdio client — the reference Studio integration.

Stdlib only. Vendor this file into Studio as-is; it is the executable half of
`docs/plexar/07-studio-api-contract.md`, and `check_api_drift.py` pins both
against the upstream protocol types.

Wire: newline-delimited JSON-RPC 2.0 on the child's stdin/stdout. Stdout carries
only frames; stderr carries diagnostics. Closing stdin shuts the runtime down.
"""
from __future__ import annotations

import itertools
import json
import os
import queue
import subprocess
import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterator

CONTRACT_VERSION = "1"
REQUESTS = ("initialize", "session/prompt", "shutdown")
NOTIFICATIONS = ("session.event", "session.status", "subagent.started", "subagent.finished")

DEFAULT_HARNESS_ROOT = Path(os.environ.get("PLEXAR_HARNESS_ROOT", r"C:\Code\Personal\plexar-harness"))


class HarnessError(RuntimeError):
    """A JSON-RPC error response, or the runtime exiting underneath a call."""


@dataclass
class Notification:
    method: str
    params: dict[str, Any]

    @property
    def session_id(self) -> str | None:
        return self.params.get("sessionId") or self.params.get("parentSessionId")


@dataclass
class HarnessClient:
    """One harness runtime process. One client can host many sessions."""

    workspace: Path
    profile: str = "plexar-sdk"
    harness_root: Path = DEFAULT_HARNESS_ROOT
    node: str = "node"
    env: dict[str, str] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self._ids = itertools.count(1)
        self._pending: dict[int, queue.Queue] = {}
        self._events: queue.Queue[Notification | None] = queue.Queue()
        self._lock = threading.Lock()
        self._proc: subprocess.Popen | None = None
        self.stderr_tail: list[str] = []

    # -- lifecycle -----------------------------------------------------------------
    def command(self) -> list[str]:
        loader = (self.harness_root / "node_modules/tsx/dist/esm/index.mjs").resolve().as_uri()
        return [self.node, "--import", loader, str(self.harness_root / "apps/cli/src/bin.ts"), "--profile", self.profile]

    def start(self) -> None:
        env = {**os.environ, "TSX_TSCONFIG_PATH": str(self.harness_root / "tsconfig.json"), **self.env}
        self._proc = subprocess.Popen(
            self.command(), cwd=self.workspace, env=env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding="utf-8", bufsize=1,
        )
        threading.Thread(target=self._read_stdout, daemon=True).start()
        threading.Thread(target=self._read_stderr, daemon=True).start()

    def close(self, timeout: float = 30) -> int | None:
        if not self._proc:
            return None
        try:
            if self._proc.poll() is None:
                try:
                    self.request("shutdown", None, timeout=timeout)
                except HarnessError:
                    pass
                self._proc.stdin.close()  # EOF is the runtime's bounded shutdown
            return self._proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            self._proc.kill()
            return self._proc.wait()

    def __enter__(self) -> "HarnessClient":
        self.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # -- protocol ------------------------------------------------------------------
    def request(self, method: str, params: Any, timeout: float = 120) -> Any:
        if method not in REQUESTS:
            raise ValueError(f"{method!r} is not in contract v{CONTRACT_VERSION}: {REQUESTS}")
        rid = next(self._ids)
        box: queue.Queue = queue.Queue(maxsize=1)
        with self._lock:
            self._pending[rid] = box
            frame = {"jsonrpc": "2.0", "id": rid, "method": method}
            if params is not None:
                frame["params"] = params
            self._proc.stdin.write(json.dumps(frame) + "\n")
            self._proc.stdin.flush()
        try:
            reply = box.get(timeout=timeout)
        except queue.Empty:
            raise HarnessError(f"{method}: no reply in {timeout}s; stderr tail: {self.stderr_tail[-5:]}") from None
        if reply is None:
            raise HarnessError(f"{method}: runtime exited; stderr tail: {self.stderr_tail[-5:]}")
        if "error" in reply:
            raise HarnessError(f"{method}: {reply['error']}")
        return reply.get("result")

    def initialize(self, provider: str = "plexar", model: str | None = None, **extra: Any) -> dict:
        model = model or os.environ.get("PLEXAR_MODEL", "qwen3.8-27b")
        return self.request("initialize", {"cwd": str(self.workspace), "provider": provider, "model": model, **extra})

    def prompt(self, text: str, session_id: str | None = None) -> tuple[str, str]:
        """Queue one user message. Returns (session_id, message_id). Does not wait."""
        session_id = session_id or f"studio-{uuid.uuid4()}"
        result = self.request("session/prompt", {"sessionId": session_id, "contentBlocks": [{"type": "text", "text": text}]})
        return session_id, result["messageId"]

    def events(self, timeout: float | None = None) -> Iterator[Notification]:
        """Every notification, for every session in the runtime. Filter by session_id."""
        while True:
            item = self._events.get(timeout=timeout)
            if item is None:
                return
            yield item

    def run_turn(self, text: str, session_id: str | None = None, timeout: float = 900) -> tuple[str, list[Notification]]:
        """Prompt and collect this session's notifications until it goes running -> idle."""
        sid, _ = self.prompt(text, session_id)
        seen: list[Notification] = []
        was_running = False
        for n in self.events(timeout=timeout):
            if n.session_id != sid:
                continue  # upstream notifies for every session; Studio must scope client-side
            seen.append(n)
            if n.method == "session.status":
                if n.params.get("status") == "running":
                    was_running = True
                elif was_running and n.params.get("status") == "idle":
                    return sid, seen
        raise HarnessError("runtime exited mid-turn")

    # -- readers -------------------------------------------------------------------
    def _read_stdout(self) -> None:
        for line in self._proc.stdout:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                self.stderr_tail.append(f"[non-frame stdout] {line[:200]}")
                continue
            if "id" in msg and ("result" in msg or "error" in msg):
                box = self._pending.pop(msg["id"], None)
                if box:
                    box.put(msg)
            elif "method" in msg:
                self._events.put(Notification(msg["method"], msg.get("params") or {}))
        for box in list(self._pending.values()):
            box.put(None)
        self._events.put(None)

    def _read_stderr(self) -> None:
        for line in self._proc.stderr:
            self.stderr_tail = (self.stderr_tail + [line.rstrip()])[-50:]


def assistant_text(notes: list[Notification]) -> str:
    """Concatenate committed assistant text from a turn's session.event payloads."""
    out: list[str] = []
    for n in notes:
        if n.method != "session.event":
            continue
        ev = n.params.get("event") or {}
        if ev.get("type") != "assistant/message":
            continue
        message = (ev.get("data") or {}).get("message") or {}
        for block in message.get("content") or []:
            if isinstance(block, dict) and block.get("type") == "text":
                out.append(block.get("text", ""))
    return "".join(out).strip()


def turn_end_reason(notes: list[Notification]) -> str | None:
    """`turn/end` data.reason.kind of the last turn (`completed` is success), or None."""
    for n in reversed(notes):
        ev = n.params.get("event") or {}
        if ev.get("type") == "turn/end":
            return ((ev.get("data") or {}).get("reason") or {}).get("kind")
    return None


if __name__ == "__main__":  # smoke: python plexar_harness_client.py <workspace> "<task>"
    import sys

    ws = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    task = sys.argv[2] if len(sys.argv) > 2 else "Reply with exactly PLEXAR_OK."
    with HarnessClient(ws) as c:
        print("initialize ->", c.initialize())
        sid, notes = c.run_turn(task)
        kinds = sorted({(n.method, (n.params.get("event") or {}).get("type")) for n in notes}, key=str)
        print("session", sid, "notifications", len(notes))
        for k in kinds:
            print("  ", k)
        print("turn/end:", turn_end_reason(notes))
        print("assistant:", assistant_text(notes)[:500])
