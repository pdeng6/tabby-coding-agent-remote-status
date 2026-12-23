// Tabby plugin entry. Plain JS: Tabby ships the Angular JIT compiler,
// so this module needs no build step.
const { NgModule, inject } = require('@angular/core')
const { AppService, ConfigProvider, ConfigService, HostWindowService } = require('tabby-core')
const { UnreadTracker } = require('./tracker')

// Toggles live in config.yaml under "codingAgentRemoteStatus" (Settings → Config file).
class CodingAgentRemoteStatusConfigProvider extends ConfigProvider {
    constructor () {
        super()
        this.defaults = {
            codingAgentRemoteStatus: {
                flashTaskbar: true,  // flash the taskbar button while Tabby is in the background
                speak: true,         // say e.g. "my-project on build-server finished"
                overlayIcon: true,   // orange dot on the taskbar icon while any tab is unread (Windows)
            },
        }
    }
}

/** Taskbar overlay badge. Electron only implements setOverlayIcon on Windows. */
function makeOverlay (hostWindow) {
    let icon = null
    return count => {
        try {
            const win = hostWindow.getWindow?.()
            if (!win?.setOverlayIcon) {
                return
            }
            if (count === 0) {
                win.setOverlayIcon(null, '')
                return
            }
            if (!icon) {
                const canvas = document.createElement('canvas')
                canvas.width = canvas.height = 32
                const ctx = canvas.getContext('2d')
                ctx.fillStyle = '#ff9800'
                ctx.beginPath()
                ctx.arc(16, 16, 14, 0, 2 * Math.PI)
                ctx.fill()
                icon = require('@electron/remote').nativeImage.createFromDataURL(canvas.toDataURL())
            }
            win.setOverlayIcon(icon, `${count} unread agent tab${count === 1 ? '' : 's'}`)
        } catch (error) {
            console.warn('coding-agent-remote-status: overlay icon failed', error)
        }
    }
}

function speak (text) {
    try {
        speechSynthesis.speak(new SpeechSynthesisUtterance(text))
    } catch (error) {
        console.warn('coding-agent-remote-status: speech failed', error)
    }
}

class CodingAgentRemoteStatusModule {
    constructor () {
        const app = inject(AppService)
        const config = inject(ConfigService)
        const hostWindow = inject(HostWindowService)
        const options = () => config.store.codingAgentRemoteStatus ?? {}
        const overlay = makeOverlay(hostWindow)

        this.tracker = new UnreadTracker(app, {
            hasFocus: () => document.hasFocus(),
            onFocus: callback => window.addEventListener('focus', callback),
        }, {
            onAttention: (tab, text) => {
                if (options().flashTaskbar) {
                    hostWindow.flashFrame() // no-op while Tabby is focused; stops on focus
                }
                if (options().speak) {
                    speak(text)
                }
            },
            log: (...args) => console.log('coding-agent-remote-status:', ...args),
            onUnreadChange: count => {
                if (options().overlayIcon || count === 0) {
                    overlay(count)
                }
            },
        })
    }
}

NgModule({
    providers: [{ provide: ConfigProvider, useClass: CodingAgentRemoteStatusConfigProvider, multi: true }],
})(CodingAgentRemoteStatusModule)

module.exports = { default: CodingAgentRemoteStatusModule }
