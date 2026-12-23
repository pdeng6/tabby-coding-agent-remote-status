// Tracks which tabs have a coding agent's result you have not looked at yet.
// Pure logic, no Angular, so it can be tested with plain Node.
//
// hooks/tab-notify.sh, run by Claude Code, Codex or agy on the host, sets tab titles:
//   ⏳ working, ✅ finished, ❓ needs approval, ❌ stopped with an error.
// A split tab joins its panes' titles with " | ".

const UNREAD_COLOR = '#ff9801' // distinctive, so a restored tab can be recognized
const KINDS = { '✅': 'finished', '❓': 'needs approval', '❌': 'stopped with an error' }
const ATTENTION = /^\s*(✅|❓|❌)\s*(.*)$/
// agy puts this in front of our title while any of its conversations waits for you.
const AGY_PREFIX = /^\s*⚑[^·]*·\s*/

function attentionPanes (title) {
    return new Set(String(title ?? '').split(' | ').map(part => part.replace(AGY_PREFIX, '')).filter(part => ATTENTION.test(part)))
}

/** "✅ my-project · build-server" -> "my-project on build-server finished" */
function describePane (pane) {
    const [, emoji, rest] = pane.match(ATTENTION)
    const [project, host] = rest.split(' · ')
    return `${project.trim()}${host ? ` on ${host.trim()}` : ''} ${KINDS[emoji]}`
}

class UnreadTracker {
    /**
     * @param app    { tabs, activeTab, tabOpened$, tabRemoved$, activeTabChange$ } (Tabby AppService)
     * @param window { hasFocus(): boolean, onFocus(callback) }
     * @param events { onAttention(tab, text), onUnreadChange(count), log(...args) }, all optional
     */
    constructor (app, window, events = {}) {
        this.app = app
        this.window = window
        this.events = events
        this.state = new WeakMap() // tab -> { panes, savedColor }
        this.unread = new Set()

        for (const tab of app.tabs) {
            this.watch(tab)
        }
        app.tabOpened$.subscribe(tab => this.watch(tab))
        app.tabRemoved$?.subscribe(tab => this.clear(tab))
        app.activeTabChange$.subscribe(tab => this.viewed(tab))
        window.onFocus(() => this.viewed(app.activeTab))
    }

    isViewed (tab) {
        return tab === this.app.activeTab && this.window.hasFocus()
    }

    watch (tab) {
        if (!tab || this.state.has(tab)) {
            return
        }
        this.dropStaleMarker(tab)
        this.state.set(tab, { panes: attentionPanes(tab.title), savedColor: null })
        tab.titleChange$.subscribe(title => this.titleChanged(tab, title))
    }

    titleChanged (tab, title) {
        this.events.log?.('title', JSON.stringify(title), this.isViewed(tab) ? '(viewed)' : '(not viewed)')
        const s = this.state.get(tab)
        const panes = attentionPanes(title)
        const fresh = [...panes].filter(pane => !s.panes.has(pane))
        s.panes = panes
        this.dropStaleMarker(tab)

        if (panes.size === 0) {
            this.clear(tab) // the agent started working again
        } else if (fresh.length && !this.isViewed(tab)) {
            this.mark(tab)
            for (const pane of fresh) {
                this.events.onAttention?.(tab, describePane(pane))
            }
        }
    }

    viewed (tab) {
        if (tab && this.isViewed(tab)) {
            this.clear(tab)
            this.dropStaleMarker(tab)
        }
    }

    /**
     * Tabby saves tab colors on quit and restores them on start, possibly after
     * this plugin has looked at the tab. A marker color we did not set ourselves
     * in this run is stale, so remove it.
     */
    dropStaleMarker (tab) {
        if (tab.color === UNREAD_COLOR && !this.unread.has(tab)) {
            this.events.log?.('drop stale marker', JSON.stringify(tab.title))
            tab.color = null
        }
    }

    mark (tab) {
        if (this.unread.has(tab)) {
            return
        }
        this.state.get(tab).savedColor = tab.color
        tab.color = UNREAD_COLOR
        this.unread.add(tab)
        this.events.log?.('mark', JSON.stringify(tab.title))
        this.events.onUnreadChange?.(this.unread.size)
    }

    clear (tab) {
        if (!this.unread.delete(tab)) {
            return
        }
        this.events.log?.('clear', JSON.stringify(tab.title))
        // Keep a color the user picked while the tab was marked.
        if (tab.color === UNREAD_COLOR) {
            tab.color = this.state.get(tab).savedColor
        }
        this.events.onUnreadChange?.(this.unread.size)
    }
}

module.exports = { UnreadTracker, UNREAD_COLOR, describePane }
