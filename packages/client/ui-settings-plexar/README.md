---
description: "Plexar Settings sections for the Web client: Models, Account, a grouped Features switch list, Credits, and the sidebar update notice."
kind: "package-reference"
---

# @plexar/dsh-client-ui-settings-plexar

## Summary

This package is the browser half of Plexar's Settings pages. It registers five occupants: **Models** (the rig's model table and the saved default), **Account** (Plexar sign-in state and the key's source), **Features** (a grouped switch list over the profile's optional bundles, Loader plugins and tool toggles), **Credits** (crediting DeepSeek Harness and the open-source parts Plexar ships), and a sidebar **update notice** that polls the `plexarUpdate` Remote. It adds no Host-side API: every switch reuses the Remote methods the shipped Plugins and Settings pages already expose.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Compose this plugin into a Web client build; its `dsh.client.inject` names the settings shell, the locale plugin, the Remotes client, the sidebar shell and the Plexar bundle. It has no configuration. A switch whose bundle or plugins the running profile does not contain renders no row, so one build serves profiles that differ in what they mount.

<a id="understand-the-implementation"></a>
## Understand the implementation

Each section registers into the `settings.section` slot the way the shipped General and Built-in plugins sections do, and the update notice registers into `sidebar.footer.action`. The Features catalog (`src/client/catalog.ts`) is the display order and the switch wiring in one place: a `tools` feature edits the `off` setting of the Host `plexar-feature-toggles` plugin through `settings.describe` / `settings.update`; a `bundle` feature calls `listBundles` / `setBundleEnabled`; a `modules` feature calls `listPlugins` / `setPluginEnabled` for the exact package names it lists; the `aurora` feature is a per-viewer preference this browser keeps, read through `ctx.plexarAurora` from the brand plugin.

All copy routes through typed dictionaries in `src/client/locales.ts` under five `settings.plexar.*` namespaces, as the locale-owned client copy rule requires. The update notice polls every 60 seconds.

<a id="model-experience"></a>
## Model Experience

None, as the package renders browser-side settings pages and a sidebar notice, touching no prompt, tool schema, stream, or Session event.

#### KV Cache effect

None of its own. Turning a feature off removes that bundle's or plugin's contributions from later launches, and the prefix those rows contributed changes with them.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **A switch is as granular as its package.** `modules` features name whole packages, so several rows served by one package cannot be switched apart. The document tools are the standing case: every stdio MCP server in the bundle is `@deepseek-ai/dsh-mcp-client`, so a switch for them would take the others down too. Per-row switching needs the Features catalog to address Loader rows by id.
- **A bundle or plugin switch takes effect on the next launch**, because the Loader mounts rows at boot; the row disappears from Settings immediately but the running process keeps what it loaded.
- **The aurora switch is per browser, not per account.** It lives in this browser's `localStorage`, so the same person sees it off on one machine and on at another.
- **Web only.** `dsh.client.platform` is `web`; the desktop app reaches these pages through the same Web client, and no native Settings surface renders them.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
