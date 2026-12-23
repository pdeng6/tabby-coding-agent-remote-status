# tabby-coding-agent-remote-status

See at a glance which [Tabby](https://tabby.sh) tab has a [Claude Code](https://claude.com/claude-code),
[Codex](https://github.com/openai/codex) or Antigravity CLI (`agy`) result you have not
looked at yet, even when the agent runs on a remote machine over SSH.

## The problem

You run several coding agents at once, each in its own Tabby tab, many of them on
remote machines over SSH. Each one works for minutes, then finishes or stops to ask
for approval. From the tab bar they all look the same, so you either keep clicking
through the tabs to check, or an agent sits waiting for you without you noticing.

Tabby's own activity dot does not help: it lights on any output, and agents print
all the time while they work. Tools that detect the agent's process on the local
machine cannot see one running on a remote host.

This project makes each agent report its state through the terminal output itself, so
it works over SSH with nothing extra running on Windows but a Tabby plugin.

## What you see

| Tab | Meaning |
| --- | --- |
| `⏳ project · host` and a moving progress bar | The agent is working |
| `✅ project · host` with an orange pulsing overlay | Finished, not viewed yet |
| `❓ project · host` with an orange pulsing overlay | Waiting for your approval, not viewed yet |
| `❌ project · host` with an orange pulsing overlay | The turn stopped with an error, not viewed yet |
| `✅` / `❓` / `❌` without orange | You have already looked |

When a tab turns orange, the plugin also flashes the taskbar button (while Tabby
is in the background), shows an orange badge on the taskbar icon until every
tab has been viewed (Windows), and says e.g. "project on host finished". Tabby
itself shows a desktop notification, except for `agy`. Only Claude Code reports `❌`.

## How it works

```
Remote host (or local)                               Windows
+-----------------------------------------+         +-------------------------------------+
| Claude Code     Codex        agy        |         | Tabby                               |
|   (hook)       (hook)   (title command) |         |   shows the title, progress bar     |
|      |            |            |        |         |   and desktop notification          |
|      +------------+------------+        |         |             |                       |
|                   v                     |         |             | title changed         |
|             tab-notify.sh               |         |             v                       |
|    turns the event into a tab title,    |         | tabby-coding-agent-remote-status    |
|     progress bar and notification       |         |   finished / needs approval / error |
|                   |                     |         |   in a tab you are not looking at?  |
|                   v                     |   SSH   |     -> orange tab, taskbar flash,   |
|            terminal output              |-------->|        badge, speech                |
+-----------------------------------------+         +-------------------------------------+
```

1. **Hook** (`hooks/tab-notify.sh`). Claude Code runs it on these events and
   writes the `terminalSequence` it prints to the terminal:

   | Event | State | Sequences |
   | --- | --- | --- |
   | `UserPromptSubmit` | working | title `⏳ …`, progress on (OSC 9;4;3) |
   | `PostToolUse`, `PostToolUseFailure` | working | same; brings the tab back to `⏳` after you approve a tool, and refreshes the progress bar |
   | `Stop` | done | progress off, title `✅ …`, notification, BEL |
   | `Notification` (`permission_prompt`) | ask | progress off, title `❓ …`, notification, BEL |
   | `StopFailure` | error | progress off, title `❌ …`, notification, BEL |

   `❌` comes from `StopFailure`, not `PostToolUseFailure`: tool failures are
   frequent in the middle of a turn, so they only mean "still working".

   Codex runs the same script from `~/.codex/hooks.json`:

   | Codex event | State |
   | --- | --- |
   | `UserPromptSubmit`, `PostToolUse` | working |
   | `PermissionRequest` | ask |
   | `Stop` | done |
   | `Interrupt` | idle: progress off, title without an emoji |

   Codex has no `terminalSequence` output and starts hooks without a controlling
   terminal, so the script finds the Codex process among its ancestors and writes
   to that process's terminal.

   `agy` runs the script as its custom `title` command instead of a hook, and the
   script turns the state `agy` reports into the title and the progress bar. It
   sends no desktop notification.

   The sequences are ordinary terminal output, so they travel over SSH like any
   other text. Nothing runs on Windows except Tabby.

2. **Title is the state.** Tabby shows the OSC 0 title on the tab. Claude
   Code's own title updates are turned off (`CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`)
   so they do not overwrite it. For Codex, `[tui] terminal_title = []` does the same.

3. **Plugin** (`plugin/`). It subscribes to each tab's title. When a title gains
   a new `✅`, `❓` or `❌` part while you are not looking at that tab (another tab
   is active, or Tabby is in the background), it gives the tab the marker color
   `#ff9801`. Viewing the tab, or the title going back to `⏳`, removes it.
   `plugin/custom.css` turns Tabby's thin tab color bar into a full orange overlay
   for that one color only.

### Why not simpler approaches

- **Tabby's activity dot** lights on *any* output. Claude's spinner and status
  line keep printing, so the dot cannot tell "finished" from "busy".
- **Hiding the dot while a progress bar is shown** fails because Tabby clears an
  OSC 9;4 progress bar after 15 s without a refresh.
- **[tabby-claude-status](https://www.npmjs.com/package/tabby-claude-status)**
  (another author) writes status to `%TEMP%` and matches tabs by Windows process
  IDs, so it only works when Claude runs on the Windows machine itself or in WSL.

## Requirements

### Tabby

**Tested with Tabby 1.0.239-nightly.0** on Windows x64: the GitHub Actions build
of commit `4f0654da` (2026-12-01), Electron 43.

| Tabby version | What works |
| --- | --- |
| 1.0.239 nightly or later | Everything |
| 1.0.238 and older, untested | Tab titles, the orange marker, taskbar flash, badge and speech should work: the plugin only uses tab, window and config APIs that 1.0.238 already has. No desktop notification and no progress bar: Tabby's OSC 9 / 9;4 support came after 1.0.238 (commit `6f2c7b09`, 2026-11-24) |

Until a release newer than 1.0.238 is out, the nightly is downloadable from the
[Tabby build workflow](https://github.com/Eugeny/tabby/actions/workflows/build.yml)
artifacts ("Windows installer (x64)"). Nightlies do not update themselves.

### Hosts running the agents

| Agent | Tested versions | Status |
| --- | --- | --- |
| Claude Code | 2.1.293, 2.1.353, 2.1.354 | Supported. Needs hook `terminalSequence` support |
| Codex CLI | 0.162.0, 0.180.0 | Supported without the shared background server (see Limitations) |
| Antigravity CLI (`agy`) | 1.6.3 | Supported, needs plugin 0.3.0 or later. No desktop notification |

Versions not listed are untested.

- bash and `jq`

**tmux is optional.** Running the agent directly in the SSH session works as is.
If you do use tmux:

| tmux version | What to set |
| --- | --- |
| 3.3 or later | `allow-passthrough on`, or tmux drops the sequences (see Install) |
| Older, e.g. 3.2a | Nothing: the option does not exist and sequences always pass |

Tested with tmux 3.4 for Claude Code and 3.2a for Codex and `agy`.

## Install

### 1. Hook, on every host where an agent runs

```bash
scripts/install-hooks.sh                                  # this machine
scripts/install-hooks.sh user@192.0.2.10                # a remote machine over SSH
scripts/install-hooks.sh --name build-box user@192.0.2.10   # with a tab label
scripts/install-hooks.sh --agent codex [--name LABEL] [SSH_TARGET]     # for Codex
scripts/install-hooks.sh --agent agy [--name LABEL] [SSH_TARGET]       # for the Antigravity CLI
```

The script copies `tab-notify.sh` to `~/.claude/hooks/` and merges the hooks and
env settings into `~/.claude/settings.json`. It keeps your other hooks and
settings, saves a backup `settings.json.bak-<timestamp>-<pid>`, and is safe to
run again. `--name` sets `CODING_AGENT_TAB_HOST`, the host label shown in the tab;
use it when `hostname -s` is unhelpful, such as a container ID.

Restart running Claude sessions with `claude --continue` so the env settings
apply. `hooks/settings.example.json` shows the resulting settings if you prefer
to edit by hand.

For Codex, the script merges the hooks into `~/.codex/hooks.json` and sets
`terminal_title = []` in `~/.codex/config.toml`, with backups of both. Restart
Codex afterwards; it asks once to review the new hooks, choose "Trust all and
continue".

Codex must also run without its background server, because hooks run by that
server cannot reach your tab. Plain `codex` starts the server by itself. Either
start Codex with `codex --no-daemon`, or stop the server once with
`codex app-server daemon stop` and turn off auto-start in `~/.codex/config.toml`
(tested with 0.180.0):

```toml
[features]
daemon_auto_start = false
```

For `agy`, the script sets the `title` command in
`~/.gemini/antigravity-cli/settings.json`, with a backup. It replaces a title
command you already have. Restart `agy` afterwards.

### 2. tmux, only if the agent runs inside tmux

Inside tmux, the sequences are wrapped for tmux passthrough, and tmux 3.3 and later
drops them unless you allow it (older versions have no such option and need nothing). Add `tmux/tmux.conf` to `~/.tmux.conf`, and apply it to
the running server:

```bash
tmux set -g allow-passthrough on
```

`on` covers visible panes only, so an agent that finishes in a background tmux
window may not reach Tabby. tmux 3.4 and later accept `all` for that case (from
the tmux behavior, not tested here).

Leave `set-titles` off, or tmux will overwrite the title set by the hook.

### 3. Plugin, in Tabby on Windows

```bash
scripts/package-plugin.sh        # runs the tests, writes dist/tabby-coding-agent-remote-status-<version>.zip
```

1. Quit Tabby. When upgrading from `tabby-claude-remote-status` (0.2.x), delete
   that folder from `plugins\node_modules\`, or both plugins will run. If you
   changed options under `claudeRemoteStatus:` in `config.yaml`, rename the key
   to `codingAgentRemoteStatus:`.
2. Unzip into `%APPDATA%\tabby\plugins\node_modules\`, so that
   `…\node_modules\tabby-coding-agent-remote-status\package.json` exists. Watch out
   for an extra folder level from the unzip tool.
3. Start Tabby. **Settings → Plugins** lists `coding-agent-remote-status`.
4. **Settings → Appearance → Custom CSS**: paste `plugin/custom.css`.
5. In `%APPDATA%\tabby\config.yaml` make sure SSH tabs follow remote titles:

   ```yaml
   profileDefaults:
     ssh:
       disableDynamicTitle: false
   ```

The plugin is plain JavaScript. Tabby ships the Angular JIT compiler, so it needs
no build step. If Tabby offers to "upgrade" it, decline: that would be a
different npm package with the same name.

## Options

In Tabby, **Settings → Config file**, all default to `true`:

```yaml
codingAgentRemoteStatus:
  flashTaskbar: true   # flash the taskbar button while Tabby is in the background
  speak: true          # spoken announcement with a Windows voice
  overlayIcon: true    # orange badge on the taskbar icon while any tab is unread
```

To change the overlay look, edit `plugin/custom.css` (color, opacity, or remove
the `animation` line to stop the pulse).

## Troubleshooting

Open the console with **Settings → Application → Debugging → Open DevTools**
(Ctrl+Shift+I is bound to "focus all panes" in Tabby), then filter for
`coding-agent-remote-status`. The plugin logs every title change and every mark/clear.

| Symptom | Cause and fix |
| --- | --- |
| Plugin missing in Settings → Plugins | Wrong folder level, or `package.json` lacks `author` (Tabby skips such plugins) |
| Title never changes | `disableDynamicTitle: true` in Tabby; Claude inside tmux without `allow-passthrough`; Claude session started before the hook env was set (restart it) |
| Codex title never changes | Hooks not trusted yet; or Codex is attached to its background server: start it with `codex --no-daemon` |
| Title changes but no desktop notification or progress bar | Tabby 1.0.238 or older |
| One tab stays orange forever | A marker color saved when Tabby quit and restored on start. Fixed in 0.2.2 (`drop stale marker` in the log); otherwise close and reopen the tab |
| `SplitTabDropZoneComponent.layout` error in the console | A Tabby bug when dragging tabs, unrelated to this plugin |

Check the hook itself on the host:

```bash
echo '{"cwd":"/tmp/demo"}' | bash ~/.claude/hooks/tab-notify.sh done
```

## Limitations

- Codex attached to its background server (`codex app-server daemon`) runs hooks
  in that server, which has no terminal, so the tab does not change. Plain
  `codex` starts that server by itself; use `codex --no-daemon`.
- Codex has no hook for a failed turn (e.g. an API error), so the tab keeps `⏳`
  until your next message.
- `agy` shows `✅` after a turn you interrupt with Esc. What it shows after a
  failed turn is untested.
- In Claude Code, a turn interrupted with Esc fires no `Stop` hook, so the tab keeps `⏳` until
  your next message.
- In a split tab the orange marks the whole tab, not the pane.
- Agents in panes or windows of the same tmux session share one Tabby title and
  progress bar, so the last one to update wins. Give each agent its own Tabby tab
  or Tabby split pane to see them separately.
- `custom.css` matches the inline style Tabby writes for the color bar. A Tabby
  change to that markup would need a CSS update.

## Develop

```bash
node plugin/test.js      # logic tests, plain Node, no Tabby needed
```

`plugin/tracker.js` holds all logic and has no Angular dependency.
`plugin/index.js` wires it to Tabby's `AppService`, `ConfigService` and
`HostWindowService`.

## License

MIT
