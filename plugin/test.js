// Run: node test.js
const assert = require('assert')
const { UnreadTracker, UNREAD_COLOR, describePane } = require('./tracker')

class Subject {
    constructor () { this.subs = [] }
    subscribe (fn) { this.subs.push(fn) }
    next (v) { this.subs.forEach(fn => fn(v)) }
}

function makeTab (title = '', color = null) {
    const tab = { title, color, titleChange$: new Subject() }
    tab.setTitle = t => { tab.title = t; tab.titleChange$.next(t) }
    return tab
}

function setup () {
    const a = makeTab('⏳ proj-a · host'), b = makeTab('bash')
    const app = { tabs: [a, b], activeTab: a, tabOpened$: new Subject(), tabRemoved$: new Subject(), activeTabChange$: new Subject() }
    const win = { focused: true, cb: null, hasFocus () { return this.focused }, onFocus (cb) { this.cb = cb } }
    const said = [], counts = []
    const tracker = new UnreadTracker(app, win, {
        onAttention: (tab, text) => said.push(text),
        onUnreadChange: count => counts.push(count),
    })
    const activate = tab => { app.activeTab = tab; app.activeTabChange$.next(tab) }
    return { a, b, app, win, tracker, activate, said, counts }
}

const tests = {
    'agy needs-you prefix keeps the mark and is not announced twice' () {
        const { a, b, activate, said } = setup()
        activate(b)
        a.setTitle('❓ proj-a · host')
        a.setTitle('⚑ 1 needs you · ❓ proj-a · host')
        assert.strictEqual(a.color, UNREAD_COLOR)
        assert.deepStrictEqual(said, ['proj-a on host needs approval'])
        a.setTitle('⚑ 1 needs you · ⏳ proj-a · host')
        assert.strictEqual(a.color, null)
    },
    'finishing in a background tab marks it' () {
        const { a, b, activate } = setup()
        activate(b)
        a.setTitle('✅ proj-a · host')
        assert.strictEqual(a.color, UNREAD_COLOR)
    },
    'working never marks, however much output' () {
        const { a, b, activate } = setup()
        activate(b)
        a.setTitle('⏳ proj-a · host')
        assert.strictEqual(a.color, null)
    },
    'viewing the tab clears the mark and restores the user color' () {
        const { a, b, activate } = setup()
        a.color = '#123456'
        activate(b)
        a.setTitle('❓ proj-a · host')
        assert.strictEqual(a.color, UNREAD_COLOR)
        activate(a)
        assert.strictEqual(a.color, '#123456')
    },
    'viewed result stays clear when nothing new happens' () {
        const { a, b, activate } = setup()
        activate(b)
        a.setTitle('✅ proj-a · host')
        activate(a)
        activate(b)
        a.setTitle('✅ proj-a · host') // same title again (e.g. redraw)
        assert.strictEqual(a.color, null)
    },
    'finishing while you watch does not mark' () {
        const { a } = setup()
        a.setTitle('✅ proj-a · host')
        assert.strictEqual(a.color, null)
    },
    'active tab but window in background marks, focus clears' () {
        const { a, win } = setup()
        win.focused = false
        a.setTitle('✅ proj-a · host')
        assert.strictEqual(a.color, UNREAD_COLOR)
        win.focused = true
        win.cb()
        assert.strictEqual(a.color, null)
    },
    'starting work again clears the mark' () {
        const { a, b, activate } = setup()
        activate(b)
        a.setTitle('✅ proj-a · host')
        a.setTitle('⏳ proj-a · host')
        assert.strictEqual(a.color, null)
    },
    'split tab: a new finished pane marks, an old one does not' () {
        const { a, b, activate } = setup()
        a.setTitle('✅ x · host | ⏳ y · host')
        activate(b)
        a.setTitle('✅ x · host | ✅ y · host')
        assert.strictEqual(a.color, UNREAD_COLOR)
        activate(a)
        activate(b)
        a.setTitle('✅ x · host | ⏳ y · host')
        assert.strictEqual(a.color, null)
    },
    'newly opened and restored tabs are handled' () {
        const { app, activate } = setup()
        const c = makeTab('bash', UNREAD_COLOR) // restored with a stale marker
        app.tabs.push(c)
        app.tabOpened$.next(c)
        assert.strictEqual(c.color, null)
        c.setTitle('✅ proj-c · host')
        assert.strictEqual(c.color, UNREAD_COLOR)
        activate(c)
        assert.strictEqual(c.color, null)
    },
    'a marker color restored after the plugin started is dropped on view and on title change' () {
        const { a, b, activate } = setup()
        b.color = UNREAD_COLOR // Tabby applied the saved color late
        activate(b)
        assert.strictEqual(b.color, null)
        a.color = UNREAD_COLOR
        activate(b)
        a.setTitle('⏳ proj-a · host')
        assert.strictEqual(a.color, null)
        a.setTitle('✅ proj-a · host') // and real marking still works afterwards
        assert.strictEqual(a.color, UNREAD_COLOR)
    },
    'an error marks the tab like a result' () {
        const { a, b, activate } = setup()
        activate(b)
        a.setTitle('❌ proj-a · host')
        assert.strictEqual(a.color, UNREAD_COLOR)
    },
    'announces each fresh result once, and nothing while you watch' () {
        const { a, b, activate, said } = setup()
        a.setTitle('✅ proj-a · host') // watching
        activate(b)
        a.setTitle('⏳ proj-a · host')
        a.setTitle('❓ proj-a · host')
        a.setTitle('❓ proj-a · host') // repeat
        assert.deepStrictEqual(said, ['proj-a on host needs approval'])
    },
    'unread count follows marks, views and closed tabs' () {
        const { a, b, app, activate, counts } = setup()
        const c = makeTab('bash')
        app.tabs.push(c)
        app.tabOpened$.next(c)
        activate(b)
        a.setTitle('✅ proj-a · host')
        c.setTitle('✅ proj-c · host')
        activate(a)
        app.tabRemoved$.next(c)
        assert.deepStrictEqual(counts, [1, 2, 1, 0])
    },
    'describes titles without a host' () {
        assert.strictEqual(describePane('✅ my-project · build-server'), 'my-project on build-server finished')
        assert.strictEqual(describePane('❌ build'), 'build stopped with an error')
    },
}

let failed = 0
for (const [name, fn] of Object.entries(tests)) {
    try { fn(); console.log('ok  ', name) } catch (e) { failed++; console.log('FAIL', name, '-', e.message) }
}
process.exit(failed ? 1 : 0)
