"""Fail when upstream's SDK wire drifts from the Studio contract.

Run after every `git merge upstream/master` (and in CI):

    python packages/bundle/plexar/studio/check_api_drift.py

Compares three things that must agree:
  1. upstream `packages/sdk/protocol/src/types.ts` (the source of truth),
  2. this directory's `plexar_harness_client.py` (REQUESTS / NOTIFICATIONS),
  3. `docs/plexar/07-studio-api-contract.md` (the pinned fingerprint line).
Exit 0 = in sync. Exit 1 = drift; the output names what moved.
"""
from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
TYPES = ROOT / "packages/sdk/protocol/src/types.ts"
CONTRACT = ROOT / "docs/plexar/07-studio-api-contract.md"
sys.path.insert(0, str(Path(__file__).parent))
import plexar_harness_client as client  # noqa: E402

PINNED_INTERFACES = (
    "InitializeParams", "InitializeResult", "SessionPromptParams", "SessionPromptResult",
    "SdkEncodedImageBlock", "SessionEventNotification", "SessionStatusNotification",
    "SubagentStartedNotification", "SubagentFinishedNotification",
    "HarnessSdkNotificationMap", "HarnessSdkRequestMap",
)


def interface_body(src: str, name: str) -> str | None:
    m = re.search(r"export (?:interface|type) %s\b[^{=]*[{=]" % re.escape(name), src)
    if not m:
        return None
    if src[m.end() - 1] == "=":
        return src[m.end(): src.index("\n", m.end())].strip()
    depth, i = 1, m.end()
    while depth and i < len(src):
        depth += {"{": 1, "}": -1}.get(src[i], 0)
        i += 1
    body = src[m.end(): i - 1]
    body = re.sub(r"/\*.*?\*/|//[^\n]*", "", body, flags=re.S)  # comments are not wire
    return " ".join(body.split())


def map_keys(body: str) -> tuple[str, ...]:
    return tuple(re.findall(r"'([^']+)'\s*:", body))


def fingerprint(src: str) -> str:
    parts = [f"{n}={interface_body(src, n)}" for n in PINNED_INTERFACES]
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:16]


def main() -> int:
    src = TYPES.read_text(encoding="utf8")
    fail = []
    missing = [n for n in PINNED_INTERFACES if interface_body(src, n) is None]
    if missing:
        fail.append(f"upstream no longer declares: {missing}")
    req = map_keys(interface_body(src, "HarnessSdkRequestMap") or "")
    note = map_keys(interface_body(src, "HarnessSdkNotificationMap") or "")
    if req != client.REQUESTS:
        fail.append(f"requests: upstream {req} != client {client.REQUESTS}")
    if note != client.NOTIFICATIONS:
        fail.append(f"notifications: upstream {note} != client {client.NOTIFICATIONS}")
    fp = fingerprint(src)
    doc = CONTRACT.read_text(encoding="utf8") if CONTRACT.exists() else ""
    pinned = re.search(r"Wire fingerprint: `([0-9a-f]{16})`", doc)
    if not pinned:
        fail.append("contract doc has no 'Wire fingerprint: `...`' line")
    elif pinned.group(1) != fp:
        fail.append(f"wire fingerprint moved: contract {pinned.group(1)} != upstream {fp}; "
                    "re-read types.ts, update the contract + client, then re-pin")
    for m in client.REQUESTS + client.NOTIFICATIONS:
        if f"`{m}`" not in doc:
            fail.append(f"contract doc never names `{m}`")
    if fail:
        print("API DRIFT (contract v%s):" % client.CONTRACT_VERSION)
        for f in fail:
            print("  -", f)
        return 1
    print(f"in sync: contract v{client.CONTRACT_VERSION}, {len(req)} requests, {len(note)} notifications, fingerprint {fp}")
    return 0


if __name__ == "__main__":
    if "--print-fingerprint" in sys.argv:
        print(fingerprint(TYPES.read_text(encoding="utf8")))
        sys.exit(0)
    sys.exit(main())
