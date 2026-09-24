English | [中文](README.zh.md)

# plexar-tools

Host-free document and file tools, shared between DeepSeek Harness and Chat under decision chat-DEC-397 (Chat and Harness stay separate products; the Harness team owns every tool that touches no host, and Chat consumes them over MCP).

## What this package is

`plexar_tools` is a stdlib-only Python package with two parts:

- `plexar_tools.office` — the document model and format readers/writers (Word, Excel, PowerPoint, PDF, HTML, CSV, plain text) copied from Chat's `chat/office/`. It parses and renders bytes; it has no knowledge of a user, a store, a bucket, or a conversation.
- `plexar_tools.tools` — exactly four tools built on `office`: `read_file`, `find_in_file`, `query_sheet`, `convert_document`. Each tool receives only bytes/text and arguments and returns a `ToolResult`. None of them import a user, store, bucket, R2, conversation, sub, `App`, or `chat.api`/`chat.store` concept (INVARIANT-OWNSCOPE, binding on the harness side per chat-DEC-397).

## The chat-DEC-397 boundary

Chat has no host access and serves many users; the Harness has host access and serves one user, and nobody hosts it for other people. Tools that touch no host — document parsing, format conversion, in-memory search — are shared through this package and consumed over MCP. The agent loop, personas, and model-facing prompts are not shared, and never move here.

A shared tool in this package receives only bytes/text and arguments. Ownership resolution (naming a file, resolving it to a stored object, checking who owns it) stays in the consumer — historically `chat/api`'s `App._resolve_attached`, and the harness's own MCP server for `dsh`. This package holds the `ToolResult` envelope (`available`/`reason`/`action`) and the T84 read/search bounds; it never resolves a name to a stored file itself.

Code in `office/` and `tools/` is copied byte-for-byte from `plexar-chat/chat/office/` and `plexar-chat/chat/tools/`, with only the minimum import rewrites (`chat.office` → `plexar_tools.office`, `chat.tools` → `plexar_tools.tools`); relative imports are unchanged. Tool names stay `read_file` / `find_in_file` / `query_sheet` / `convert_document` byte-exact. Chat keeps its own in-tree copy until an MCP server built on this package (tracked separately) passes Chat's existing test suite, and deletes its copy then, so there is one implementation rather than two that drift.

## Running the tests

```sh
cd python/tools
python -m pip install -e ".[test]"
python -m pytest -q
```

The test suite is a trimmed copy of `plexar-chat/tests`' office/tools coverage: files that exercise only `office/` or the four tools directly are copied whole; files that also exercise `chat.api.App`, `chat.store`, a `sub`, or a browser keep only their office/tools-only arms, or stay in Chat entirely when no arm qualifies.

Some tests double-check written files with independent readers (openpyxl, pypdf, pdfminer.six, python-docx, python-pptx, fonttools). Those tests skip when the readers are not installed; install them to run the full set.
