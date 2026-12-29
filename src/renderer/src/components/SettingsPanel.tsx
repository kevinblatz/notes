/** Settings: only the essentials. Window, hotkeys, trading tools, writing defaults, appearance, backup. */
import { FONT_KEYS, FONT_LABELS, FONT_SIZES } from '@shared/content'
import { BANNER_TEXT, BANNER_TITLE } from '@shared/dailyBanner'
import { OPACITY_SHORTCUT_LABELS, opacityPercent, THEME_LABELS, THEMES } from '@shared/preferences'
import type { DockSide, FontKey, ReducedMotion, Startup, ThemeKey } from '@shared/types'
import { cloudKeptLine } from '@shared/upgrade'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { openPanel, setSolidWhileInUse, toast, updatePreferences } from '../state/actions'
import { setState, useStore } from '../state/store'
import { HotkeySettings, TradingSettings } from './HotkeySettings'
import { keys, MAC } from '../lib/platform'
import { Sheet } from './Sheet'
import { OpacitySlider, useShownOpacity } from './TitleBar'
import { Segmented, Switch } from './ui'
import { useCloudKept } from './UpgradeCopies'

/** The same slider and switch as the title bar's opacity control. */
function OpacitySettings() {
  const value = useShownOpacity()
  const solidWhileInUse = useStore((s) => s.prefs.opacitySolidOnHover)
  return (
    <>
      <div className="setting-block opacity-setting">
        <div className="setting-row">
          <div>
            <div className="setting-label">Opacity</div>
            <div className="setting-help">
              See what is behind the notes. Quicker: scroll over the drop in the title bar, or press {keys(OPACITY_SHORTCUT_LABELS.down)} / {keys(OPACITY_SHORTCUT_LABELS.up)}.
            </div>
          </div>
          <span className="opacity-value" aria-hidden="true">{opacityPercent(value)}%</span>
        </div>
        <OpacitySlider />
      </div>
      <div className="setting-row">
        <div>
          <div className="setting-label">Solid while I use it</div>
          <div className="setting-help">While see-through, the notes turn solid when the pointer is on them or you type in them.</div>
        </div>
        <Switch label="Solid while I use it" checked={solidWhileInUse} onChange={setSolidWhileInUse} />
      </div>
    </>
  )
}

/** The underline and autocorrect switches, and the words added with "Add to dictionary". */
function SpellingSettings() {
  const on = useStore((s) => s.prefs.spellcheck)
  const fixing = useStore((s) => s.prefs.autocorrect)
  const words = useStore((s) => s.prefs.spellingWords)
  const sorted = [...words].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return (
    <>
      <div className="setting-row">
        <div>
          <div className="setting-label">Underline misspelled words</div>
          <div className="setting-help">The app’s own checker, which knows trading terms like FVG, NWOG and CHoCH. Organize ({keys('Ctrl+Shift+O')}) corrects words either way.</div>
        </div>
        <Switch label="Underline misspelled words" checked={on} onChange={(next) => void updatePreferences({ spellcheck: next })} />
      </div>
      <div className="setting-row">
        <div>
          <div className="setting-label">Fix spelling as I type</div>
          <div className="setting-help">Only when it is sure (teh → the, dont → don’t, fvg → FVG). Backspace right after keeps what you typed and adds it to your dictionary.</div>
        </div>
        <Switch label="Fix spelling as I type" checked={fixing} onChange={(next) => void updatePreferences({ autocorrect: next })} />
      </div>
      <div className="setting-block">
        <div className="setting-label">Your dictionary</div>
        <div className="setting-help">
          {words.length === 0 ? 'Empty. Right-click an underlined word and choose Add to dictionary: it is never underlined or changed again.' : 'Never underlined, and never changed by Organize or as you type.'}
        </div>
        {words.length > 0 ? (
          <ul className="word-list" aria-label="Your dictionary">
            {sorted.map((word) => (
              <li key={word} className="word-chip">
                <span>{word}</span>
                <button type="button" aria-label={`Remove ${word} from your dictionary`} title="Remove" onClick={() => void updatePreferences({ spellingWords: words.filter((w) => w !== word) })}>
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </>
  )
}

const START = MAC ? 'Open when I log in' : 'Start with Windows'

export function SettingsPanel() {
  const prefs = useStore((s) => s.prefs)
  const windowStatus = useStore((s) => s.windowStatus)
  const app = useStore((s) => s.app)
  const cloudKept = useCloudKept()
  const startupSupported = app?.platform === 'win32' || app?.platform === 'darwin'
  // Windows knows whether it starts the app: asked as Settings opens, and as he comes back (from Task Manager, maybe).
  const [startup, setStartup] = useState<Startup | null>(null)
  const askStartup = (): void => void api.startup().then(setStartup)
  useEffect(() => {
    if (!startupSupported) return
    askStartup()
    window.addEventListener('focus', askStartup)
    return () => window.removeEventListener('focus', askStartup)
  }, [startupSupported])

  return (
    <Sheet title="Settings" testId="settings">
      <section className="setting-section">
        <h2>Window</h2>
        <div className="setting-row">
          <div>
            <div className="setting-label">Dock to</div>
            <div className="setting-help">
              {windowStatus.dock === 'custom' ? 'The window has been moved or resized by hand. Choose a side to snap it back to half the screen.' : 'Half of the screen, next to your chart.'}
            </div>
          </div>
          <Segmented<DockSide>
            label="Dock side"
            value={windowStatus.dock === 'custom' ? ('' as DockSide) : windowStatus.dock}
            options={[
              { value: 'left', label: 'Left half' },
              { value: 'right', label: 'Right half' }
            ]}
            onChange={(side) => void api.windowAction(side === 'left' ? 'dock-left' : 'dock-right').then((status) => setState((s) => ({ windowStatus: status, prefs: { ...s.prefs, dockSide: side } })))}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Always on top</div>
            <div className="setting-help">Notes stay visible while you click and type in other apps.</div>
          </div>
          <Switch label="Always on top" checked={prefs.alwaysOnTop} onChange={(next) => void updatePreferences({ alwaysOnTop: next })} />
        </div>
        <OpacitySettings />
        <div className="setting-row">
          <div>
            <div className="setting-label">{START}</div>
            <div className="setting-help">{!startupSupported ? `Available in the installed ${MAC ? '' : 'Windows '}app.` : startup === 'switched-off' ? 'Windows has it switched off. Turn it on here, and it starts again.' : 'Opens beside your chart when you sign in, without taking keyboard focus.'}</div>
          </div>
          <Switch
            label={START}
            checked={startup === null ? prefs.launchAtStartup : startup === 'on'}
            disabled={!startupSupported}
            onChange={(next) =>
              void updatePreferences({ launchAtStartup: next }).then(() => {
                if (next && !useStore.getState().prefs.launchAtStartup) toast(MAC ? 'Only the app in your Applications folder can open by itself.' : 'Starting with Windows is only available in the installed app.', { kind: 'error' })
                askStartup()
              })
            }
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Daily banner</div>
            <div className="setting-help" data-testid="daily-banner-help">
              A big banner across the top of the screen at 8:30 AM Chicago, every day: “{BANNER_TITLE} {BANNER_TEXT}” It stays until you click its X, and it never takes the keyboard from your chart. Trading Notes has to be running: if the computer is off or asleep at 8:30, the banner comes up as soon as it is back that day.
            </div>
          </div>
          <Switch label="Daily banner" checked={prefs.dailyBanner} onChange={(next) => void updatePreferences({ dailyBanner: next })} />
        </div>
      </section>

      <section className="setting-section" aria-label="Hotkeys">
        <h2>Hotkeys</h2>
        <HotkeySettings />
      </section>

      <section className="setting-section" aria-label="Candle timer and risk calculator">
        <h2>Candle timer and risk calculator</h2>
        <TradingSettings />
      </section>

      <section className="setting-section">
        <h2>Writing</h2>
        <div className="setting-row">
          <div>
            <div className="setting-label">Default font</div>
            <div className="setting-help">Used wherever a note does not set its own font.</div>
          </div>
          <select className="select" aria-label="Default font" value={prefs.fontFamily} onChange={(event) => void updatePreferences({ fontFamily: event.target.value as FontKey })}>
            {FONT_KEYS.map((key) => (
              <option key={key} value={key}>{FONT_LABELS[key]}</option>
            ))}
          </select>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Default text size</div>
          </div>
          <select className="select" aria-label="Default text size" value={prefs.fontSize} onChange={(event) => void updatePreferences({ fontSize: Number(event.target.value) })}>
            {[...new Set([...FONT_SIZES.filter((size) => size <= 26), 18, 20, prefs.fontSize])].sort((a, b) => a - b).map((size) => (
              <option key={size} value={size}>{size} px</option>
            ))}
          </select>
        </div>
      </section>

      <section className="setting-section" aria-label="Spelling">
        <h2>Spelling</h2>
        <SpellingSettings />
      </section>

      <section className="setting-section">
        <h2>Appearance</h2>
        <div className="setting-row">
          <div className="setting-label">Theme</div>
          <Segmented<ThemeKey> label="Theme" value={prefs.theme} options={THEMES.map((theme) => ({ value: theme, label: THEME_LABELS[theme] }))} onChange={(theme) => void updatePreferences({ theme })} />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Compact cards</div>
            <div className="setting-help">On the board, a note is shown without its empty lines and a long one is cut short. Click a note to see all of it, as written.</div>
          </div>
          <Switch label="Compact cards" checked={prefs.compactCards} onChange={(next) => void updatePreferences({ compactCards: next })} />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Motion</div>
            <div className="setting-help">Reduced motion turns off the short transitions.</div>
          </div>
          <Segmented<ReducedMotion>
            label="Motion"
            value={prefs.reducedMotion}
            options={[
              { value: 'system', label: MAC ? 'Follow the Mac' : 'Follow Windows' },
              { value: 'off', label: 'Normal' },
              { value: 'on', label: 'Reduced' }
            ]}
            onChange={(reducedMotion) => void updatePreferences({ reducedMotion })}
          />
        </div>
      </section>

      <section className="setting-section">
        <h2>Your data</h2>
        <div className="setting-row">
          <div>
            <div className="setting-label">Backup and import</div>
            <div className="setting-help">Export everything, notes and trade journal, to one file, or bring a backup in.</div>
          </div>
          <button type="button" className="small-button" onClick={() => openPanel('backup')}>Open</button>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Notes folder</div>
            <div className="setting-help setting-path">{app?.dataDir}</div>
          </div>
          <button type="button" className="small-button" onClick={() => void api.openDataFolder()}>Show</button>
        </div>
        {app?.errors ? (
          <div className="setting-row" data-testid="error-log">
            <div>
              <div className="setting-label">Error log</div>
              <div className="setting-help">What went wrong lately, for finding out why. Nothing you wrote is in it.</div>
            </div>
            <button type="button" className="small-button" onClick={() => void api.openErrors()}>Open</button>
          </div>
        ) : null}
        <p className="setting-help" data-testid="settings-privacy">
          Your journal is stored on this computer. The News tab reads public headlines, the economic calendar and delayed prices. It keeps them fresh while the app is open, and nothing about you is sent. Q needs no account and no API key: it works on this computer, and its optional local AI (Ollama) runs here too. Q’s study links open their sites only when you click them. <span title={app ? `Build ${app.build}` : undefined}>Version {app?.version}.</span>
        </p>
        {cloudKept ? (
          <p className="setting-help" data-testid="settings-cloud-kept">
            {cloudKeptLine(cloudKept)}
          </p>
        ) : null}
        {app ? <p className="setting-help" data-testid="settings-version">This is Trading Notes {app.version}.</p> : null}
      </section>
    </Sheet>
  )
}
