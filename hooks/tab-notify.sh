#!/usr/bin/env bash
# Mark the terminal tab with a coding agent's state (for Tabby and other terminals).
# Usage: tab-notify.sh working|done|ask|error|idle [claude|codex]   (hook JSON arrives on stdin)
#        tab-notify.sh title agy                                     (title JSON arrives on stdin)
#
# claude (default): prints {"terminalSequence": ...}; Claude Code writes it to the terminal.
# codex: Codex has no such output field, so this writes to the terminal of the
#        Codex process itself.
# agy:   runs as the Antigravity CLI "title" command, on every state change; prints
#        the plain title and agy sets it. The progress bar goes to its terminal.
# Either way the sequences travel back over SSH.

state="$1"
agent="${2:-claude}"
case "$agent" in
  claude) label=Claude ;;
  codex) label=Codex ;;
  agy) label=Antigravity ;;
  *) exit 0 ;;
esac
input=$(cat)
cwd=$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)
name=$(basename "${cwd:-$PWD}")
# Display-only text: drop control characters and keep it short.
name=$(printf '%s' "$name" | tr -d '\000-\037\177' | cut -c1-40)
# CODING_AGENT_TAB_HOST overrides an unhelpful hostname (e.g. a container ID).
# CLAUDE_TAB_HOST is its old name, still accepted.
host=$(printf '%s' "${CODING_AGENT_TAB_HOST:-${CLAUDE_TAB_HOST:-$(hostname -s 2>/dev/null)}}" | tr -d '\000-\037\177' | cut -c1-30)
name="$name · ${host:-?}"

ESC=$'\033'
BEL=$'\007'
osc() { printf '%s]%s%s' "$ESC" "$1" "$BEL"; }

if [ "$agent" = agy ]; then
  # An interrupted turn also ends as "idle", so it shows as finished.
  title=$(jq -r --arg name "$name" '
    if .tool_confirmation_pending == true then "❓ " + $name
    elif (.agent_state // "") | IN("", "authenticating", "initializing") then $name
    elif .agent_state != "idle" then "⏳ " + $name
    elif (.conversation_id // "") != "" then "✅ " + $name
    else $name end' <<<"$input" 2>/dev/null)
  title="${title:-$name}"
  state=title
fi

case "$state" in
  title)
    [ "$agent" = agy ] || exit 0
    case "$title" in
      ⏳*) seq=$(osc '9;4;3') ;;
      *) seq=$(osc '9;4;0') ;;
    esac
    # Inside tmux, the title agy sets stops at the tmux pane, so send it on too.
    [ -z "${TMUX:-}" ] || seq="$(osc "0;$title")$seq"
    ;;
  working)
    seq="$(osc "0;⏳ $name")$(osc '9;4;3')"
    ;;
  done)
    # OSC 9 text must not start with a digit (ConEmu subcommand), hence the agent name first.
    seq="$(osc '9;4;0')$(osc "0;✅ $name")$(osc "9;$label finished · $name")$BEL"
    ;;
  ask)
    seq="$(osc '9;4;0')$(osc "0;❓ $name")$(osc "9;$label needs your approval · $name")$BEL"
    ;;
  error)
    seq="$(osc '9;4;0')$(osc "0;❌ $name")$(osc "9;$label stopped with an error · $name")$BEL"
    ;;
  idle)
    # Interrupted by the user: nothing to report, just stop showing "working".
    seq="$(osc '9;4;0')$(osc "0;$name")"
    ;;
  *)
    exit 0
    ;;
esac

# Terminal of the agent process that started this script.
# Codex starts hooks without a controlling terminal, so /dev/tty does not work,
# and $SSH_TTY may name another tab. Use the terminal of the nearest agent
# ancestor; print nothing if it has none (background server, codex run by a tool).
agent_tty() {
  local pid=$PPID ppid tty comm
  while [ "${pid:-0}" -gt 1 ]; do
    read -r ppid tty comm < <(ps -o ppid=,tty=,comm= -p "$pid") || return 1
    if [ "${comm##*/}" = "$agent" ]; then
      case "$tty" in ''|'?'*|-) return 1 ;; esac
      printf '/dev/%s' "$tty"
      return 0
    fi
    pid=$ppid
  done
  return 1
}

if [ "$agent" = agy ]; then
  printf '%s\n' "$title"
fi

if [ "$agent" != claude ]; then
  tty=$(agent_tty) && [ -w "$tty" ] || exit 0
  if [ -n "${TMUX:-}" ]; then
    # tmux passthrough: double every ESC and wrap in DCS.
    seq="${ESC}Ptmux;${seq//$ESC/$ESC$ESC}${ESC}\\"
  fi
  printf '%s' "$seq" > "$tty"
  exit 0
fi

jq -nc --arg seq "$seq" '{terminalSequence: $seq}'
