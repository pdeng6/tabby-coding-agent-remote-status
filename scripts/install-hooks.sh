#!/usr/bin/env bash
# Install the tab status hook on this machine or on a remote one over SSH.
#
#   scripts/install-hooks.sh [--agent claude|codex|agy] [--name TAB_NAME] [SSH_TARGET]
#
#   --agent AGENT    claude (default), codex or agy; run once for each agent you use
#   --name TAB_NAME  host label shown in the tab (default: hostname -s);
#                    use it when the hostname is unhelpful, e.g. a container ID
#   SSH_TARGET       e.g. user@192.0.2.10; omit to install locally
#
# claude: ~/.claude/hooks/tab-notify.sh, merged into ~/.claude/settings.json
# codex:  ~/.codex/hooks/tab-notify.sh, merged into ~/.codex/hooks.json, and
#         [tui] terminal_title = [] in ~/.codex/config.toml
# agy:    ~/.gemini/antigravity-cli/hooks/tab-notify.sh, set as the "title" command
#         in ~/.gemini/antigravity-cli/settings.json
# Changed files get a backup (<file>.bak-<timestamp>-<pid>). Other hooks and
# settings are kept; running it again replaces only our entries.
set -euo pipefail

name=""
agent=claude
target=""
while [ $# -gt 0 ]; do
  case "$1" in
    --agent) agent="$2"; shift 2 ;;
    --name) name="$2"; shift 2 ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) target="$1"; shift ;;
  esac
done

case "$agent" in
  claude|codex) dir=".$agent" ;;
  agy) dir=.gemini/antigravity-cli ;;
  *) echo "unknown agent: $agent (claude, codex or agy)" >&2; exit 1 ;;
esac

repo=$(cd "$(dirname "$0")/.." && pwd)

# The functions below run on the target machine. $1 = tab name (may be empty).

tmux_note() {
  if [ -n "${TMUX:-}" ] || pgrep -u "$(id -u)" -x tmux >/dev/null 2>&1; then
    # tmux before 3.3 has no such option and always passes the sequences on.
    if [ "$(tmux show -gv allow-passthrough 2>/dev/null)" = "off" ]; then
      echo "note: tmux is in use and allow-passthrough is off; see tmux/tmux.conf in the repo" >&2
    fi
  fi
}

install_codex() {
  set -euo pipefail
  command -v jq >/dev/null || { echo "jq is required on $(hostname)" >&2; exit 1; }
  cd ~/.codex
  chmod +x hooks/tab-notify.sh
  stamp="bak-$(date +%Y%m%d-%H%M%S)-$$"
  [ -f hooks.json ] || echo '{}' > hooks.json
  [ -f config.toml ] || (umask 077; : > config.toml)
  cp -p hooks.json "hooks.json.$stamp"
  cp -p config.toml "config.toml.$stamp"

  jq --arg name "$1" '
    (if $name != "" then "CODING_AGENT_TAB_HOST=" + ($name | @sh) + " " else "" end) as $env
    | def put($event; $arg):
        .hooks[$event] = ((.hooks[$event] // [])
          | map(select((.hooks // []) | all((.command // "") | test("tab-notify\\.sh") | not)))
          + [{hooks: [{type: "command", command: ($env + "bash ~/.codex/hooks/tab-notify.sh " + $arg + " codex")}]}]);
    .hooks = (.hooks // {})
    | put("UserPromptSubmit"; "working")
    | put("PostToolUse"; "working")
    | put("PermissionRequest"; "ask")
    | put("Stop"; "done")
    | put("Interrupt"; "idle")
  ' "hooks.json.$stamp" > hooks.json

  # Stop Codex from overwriting our title. Keep a value the user already set,
  # but say so, because the tab status cannot work with it.
  if grep -qE '^[[:space:]]*(tui\.)?terminal_title[[:space:]]*=' config.toml; then
    grep -qE '^[[:space:]]*(tui\.)?terminal_title[[:space:]]*=[[:space:]]*\[[[:space:]]*\]' config.toml ||
      echo "note: ~/.codex/config.toml already sets terminal_title; change it to [] or Codex will overwrite the tab status" >&2
  elif grep -qE '^[[:space:]]*\[tui\][[:space:]]*(#.*)?$' config.toml; then
    awk '{print} !d && /^[[:space:]]*\[tui\][[:space:]]*(#.*)?$/ {print "terminal_title = []"; d=1}' \
      "config.toml.$stamp" > config.toml
  else
    printf '\n[tui]\nterminal_title = []\n' >> config.toml
  fi

  echo "$(hostname): installed for Codex; backups in ~/.codex/*.$stamp"
  tmux_note
  echo "Restart Codex. It asks to review the new hooks once: choose \"Trust all and continue\"."
  echo "Start it with: codex --no-daemon  (hooks run by its background server cannot reach the tab)"
}

install_agy() {
  set -euo pipefail
  command -v jq >/dev/null || { echo "jq is required on $(hostname)" >&2; exit 1; }
  cd ~/.gemini/antigravity-cli
  chmod +x hooks/tab-notify.sh
  [ -f settings.json ] || echo '{}' > settings.json
  backup="settings.json.bak-$(date +%Y%m%d-%H%M%S)-$$"
  cp -p settings.json "$backup"
  if jq -e '.title.command // "" | . != "" and (test("tab-notify\\.sh") | not)' settings.json >/dev/null; then
    echo "note: replacing your existing agy title command; it is kept in $backup" >&2
  fi
  jq --arg name "$1" '
    (if $name != "" then "CODING_AGENT_TAB_HOST=" + ($name | @sh) + " " else "" end) as $env
    | .title = {type: "command", command: ($env + "bash ~/.gemini/antigravity-cli/hooks/tab-notify.sh title agy")}
  ' "$backup" > settings.json
  echo "$(hostname): installed for agy; previous settings in ~/.gemini/antigravity-cli/$backup"
  tmux_note
  echo "Restart agy so the title command applies."
}

install_claude() {
  set -euo pipefail
  command -v jq >/dev/null || { echo "jq is required on $(hostname)" >&2; exit 1; }
  cd ~/.claude
  chmod +x hooks/tab-notify.sh
  [ -f settings.json ] || echo '{}' > settings.json
  backup="settings.json.bak-$(date +%Y%m%d-%H%M%S)-$$"
  cp settings.json "$backup"

  jq --arg name "$1" '
    def ours($arg): {hooks: [{type: "command", command: ("bash ~/.claude/hooks/tab-notify.sh " + $arg)}]};
    def put($event; $entry):
      .hooks[$event] = ((.hooks[$event] // [])
        | map(select((.hooks // []) | all(.command | test("tab-notify\\.sh") | not)))
        + [$entry]);
    .hooks = (.hooks // {})
    | put("UserPromptSubmit"; ours("working"))
    | put("PostToolUse"; ours("working"))
    | put("PostToolUseFailure"; ours("working"))
    | put("Stop"; ours("done"))
    | put("StopFailure"; ours("error"))
    | put("Notification"; ours("ask") + {matcher: "permission_prompt"})
    | .env = ((.env // {}) + {CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1"})
    | if $name != "" then .env.CODING_AGENT_TAB_HOST = $name else . end
  ' "$backup" > settings.json.new
  mv settings.json.new settings.json

  echo "$(hostname): installed; previous settings in ~/.claude/$backup"
  tmux_note
  echo "Restart running Claude sessions (claude --continue) so the env settings apply."
}

if [ -z "$target" ]; then
  mkdir -p ~/"$dir/hooks"
  cp "$repo/hooks/tab-notify.sh" ~/"$dir/hooks/"
  "install_$agent" "$name"
else
  ssh "$target" "mkdir -p ~/$dir/hooks"
  scp -q "$repo/hooks/tab-notify.sh" "$target:$dir/hooks/tab-notify.sh"
  ssh "$target" "bash -s -- $(printf '%q' "$name")" <<EOF
$(declare -f tmux_note "install_$agent")
install_$agent "\$1"
EOF
fi
