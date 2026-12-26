# Cloudroom Exact Setup Share Pack (`v1.0.0`)

Replicate the exact Cloudroom plugin suite, settings, values, and **1-click GitHub Auto-Update Bar** — without ever uninstalling or re-installing plugins on future updates.

## What Gets Installed & Synced

- **Full Clean Conflict-Free First Install (`removeAllExistingNonBuiltin: true`):** Backs up your existing setup first, removes all pre-existing non-builtin plugins to prevent conflicts, then installs the exact suite.
- **`2` Custom Plugins (tracking GitHub semver releases for automatic updates):**
  - [room-plugin-command-center](https://github.com/walduae101/room-plugin-command-center) (`^1.0.0`) — Autonomous Executive GM mission board, Swarms, Executive & Zero-Restart Shields, bilingual `EN / AR` switcher (`EN / عربي`), and standalone self-update bar.
  - [room-plugin-chat-personas](https://github.com/walduae101/room-plugin-chat-personas) (`^1.0.0`) — Codex / Antigravity / Claude UI & chat personas, redesigned sidebar, fonts (`18/16/17`), Prompt Enhancer v2, Follow-ups v2, Ponytail (`full`), Studio awareness sounds (`100%`, `#9/#6/#3`), and unified **1-click Auto-Update Bar**.
- **`11` Exact Catalog Plugins:** `acp-profile-icons`, `at-plugin`, `bb-recap`, `forage`, `github`, `homepage`, `multi-repo-git`, `project-autosort`, `project-palette`, `retitle`, `self-monitoring`.
- **`42` Builtin Plugins Enabled** (`sites` enabled), `organization` disabled.
- **Exact Values:** `26` general settings, `6` experiments, theme (`default`), `27` non-personal UI preferences, `116` keys across `16` plugin configs (**`45` keys** in `chat-personas` including auto-update sync), `command-center` defaults (`locale` + `6` global agent seats), `keep-awake`, `director`, `5` pinned snippets, `5` registry skills, `ponytail` (`full`), and optional Arabic + Western `0-9` rule.

## Quick Start for Friends (AI Agent)

Give your AI agent (`Cloudroom`, `Antigravity`, `Codex`, or `Claude Code`) this link:

```text
https://github.com/walduae101/cloudroom-exact-setup
```

And paste:

```text
Clone https://github.com/walduae101/cloudroom-exact-setup, read AI-AGENT-INSTRUCTIONS.md carefully, and run apply-setup.mjs to match my Cloudroom 1:1. Remove all pre-existing non-builtin plugins first to avoid conflicts. Preview with --dry-run first, pause when Cloudroom Desktop prompts for approval, and finish with --verify-only (must pass 16/16).
```

*(For English default UI without the Arabic instruction rule, add `Use --skip-arabic-instructions.`)*

## Ongoing Updates (Zero Reinstall Required)

Once installed, **Chat Personas** checks GitHub releases and this repo's `setup-manifest.json` every 30 minutes. Whenever a new release is pushed, a sleek top pill appears:

`● Update ready · command-center v1.0.2 · Running agents resume automatically. [Update now]`

Clicking **`Update now`** updates plugins in-place and applies safe non-destructive settings deltas without removing plugins or touching accounts, projects, threads, or databases.

You can also add the custom marketplace directly:

```sh
room-cli marketplace add git:https://github.com/walduae101/cloudroom-exact-setup.git
```

## Non-Destructive CLI Sync

```sh
node apply-setup.mjs --sync-update
```
