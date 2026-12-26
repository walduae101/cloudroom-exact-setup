# Cloudroom Exact Setup — AI Agent Instructions (`v1.0.0`, `2026-12-26`)

> **ملخّص سريع بالعربية (لصديقك قبل الإرسال للوكيل):**
> سلّم وكيل الذكاء الاصطناعي (`Cloudroom Agent` أو `Antigravity` أو `Codex` أو `Claude Code`) رابط المستودع فقط:
> `https://github.com/walduae101/cloudroom-exact-setup`
>
> **تحذير مهم:** يأخذ السكربت نسخة احتياطية تلقائية أولاً، ثم **يزيل جميع الإضافات غير المدمجة المثبّتة مسبقاً** على جهاز الهدف لتفادي أي تعارض، ويثبّت نفس الإضافات (`11` متجر + `chat-personas` و`command-center` من GitHub مباشرة مع التحديث التلقائي بنقرة واحدة) ويطابق نفس القيم بالضبط (`45` مفتاحاً في `chat-personas`).
>
> **رسالة جاهزة للنسخ واللصق:**
> ```text
> Clone https://github.com/walduae101/cloudroom-exact-setup, read AI-AGENT-INSTRUCTIONS.md carefully, and apply it to my Cloudroom so my plugins and settings match 1:1 with automatic GitHub updates enabled. Remove all pre-existing non-builtin plugins first to avoid conflicts. Preview with --dry-run first, pause when Cloudroom Desktop prompts for approval, and finish with --verify-only (must pass 16/16).
> ```
> *(للردود والإعداد الافتراضي بالإنجليزية بدلاً من العربية والأرقام الغربية `0-9`، أضف: `Use --skip-arabic-instructions.`)*

---

## Agent Protocol (Step-by-Step)

1. Confirm Cloudroom Desktop is running (`room-cli status --json`).
2. Clone `https://github.com/walduae101/cloudroom-exact-setup.git` (or extract `Cloudroom-Setup-Pack.zip`).
3. Run a read-only preview first:
   ```sh
   node apply-setup.mjs --dry-run
   ```
   *(Add `--skip-arabic-instructions` if the target user prefers English `Command Center` defaults and no Arabic `AGENTS.md` / `custom-instructions` rule.)*
4. Run the full exact clean install:
   ```sh
   node apply-setup.mjs
   ```
   - Automatically backs up `<dataDir>/backups/pre-setup-sync-<timestamp>/`.
   - Removes ALL pre-existing non-builtin plugins on the target Cloudroom to prevent conflicts.
   - Runs `room-cli setup apply` (ask the user to click **Apply / Approve** in Cloudroom Desktop when prompted).
   - Adds the custom marketplace `git:https://github.com/walduae101/cloudroom-exact-setup.git`.
   - Installs all `11` catalog plugins + both custom plugins from GitHub semver releases:
     - `git:https://github.com/walduae101/room-plugin-chat-personas.git@semver:^1.0.0`
     - `git:https://github.com/walduae101/room-plugin-command-center.git@semver:^1.0.0`
   - Syncs exact builtin states (`42` enabled incl. `sites`, `1` disabled `organization`), `26` general settings, `6` experiments, theme `default/default`, `27` UI prefs, all `16` plugin configs (**`45` keys** in `chat-personas`, including `setupSyncUrl`, `setupSyncAutoApply: true`, `autoCheckUpdates: true`, `appliedSetupPackVersion: "1.0.0"`), `command-center apply-defaults`, `keep-awake`, `director`, `5` snippets, `5` registry skills, `ponytail` (`full`), and optional Arabic rule.
5. Verify **16/16 parity** (strict GitHub tracking on target machines):
   ```sh
   node apply-setup.mjs --verify-only --strict-github-sources
   ```
6. Tell the user to refresh/restart Cloudroom Desktop once and sign in to their own provider accounts (`Codex`, `Antigravity`, `Cloudroom`). Never transfer credentials, tokens, or personal project data.

## Updating Later (Zero Reinstall)

- Users simply click **`Update now`** in the top **`Update ready`** bar whenever a new release is pushed to GitHub.
- Or run non-destructively via CLI:
  ```sh
  node apply-setup.mjs --sync-update
  ```
