import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  Cpu,
  Download,
  FileText,
  Mic,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Upload
} from 'lucide-react'
import { noteLabel } from '@shared/content'
import { appNow, useStore } from '../state/store'
import QProvider, { type QStatus } from './QProvider'
import VoicePicker from './voice/VoicePicker'
import { patch, preference, q, remember, restore, save, snapshot, useQ, type Fact, type Preferences } from './memory'
import { voiceOnOpen, voiceOnOpenKey } from './activation'
import { MIN_SAMPLE } from './sample'
import { HELD_OUT_SHARE } from './scenarios/holdout'
import './qSettings.css'

interface Props {
  status: QStatus
  onChange: (s: QStatus) => void
  onBack: () => void
}
const sections = [
  ['model', 'AI', Cpu],
  ['voice', 'Voice', Mic],
  ['memory', 'Memory', BookOpen],
  ['reminders', 'Reminders', Bell]
] as const

type ToggleKey = { [K in keyof Preferences]: Preferences[K] extends boolean ? K : never }[keyof Preferences]
function Toggle({ name, label, detail, disabled }: { name: ToggleKey; label: string; detail?: string; disabled?: boolean }) {
  const checked = useQ((s) => s.prefs[name])
  function change(value: boolean) {
    if (name === 'active') preference({ active: value, activatedAt: q().prefs.activatedAt || appNow() })
    else preference({ [name]: value })
  }
  return (
    <label className="qs-toggle">
      <span>
        {label}
        {detail && <small>{detail}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        disabled={disabled}
        checked={checked}
        onChange={(e) => change(e.target.checked)}
      />
    </label>
  )
}

function Reminders({ cloud }: { cloud: boolean }) {
  const prefs = useQ((s) => s.prefs)
  const disabled = !prefs.active
  return (
    <>
      <section className="qs-card">
        <Toggle
          name="active"
          label="Enable reminders"
          detail="Q checks while this app is running. Trading reminders use recorded journal entries and imports. Q cannot see live broker activity."
        />
        <Toggle
          name="events"
          label="High-impact US events"
          disabled={disabled}
          detail="Up to 15 minutes before a release on the News calendar, when the feed is available."
        />
        <Toggle
          name="daily"
          label="Weekday review"
          disabled={disabled}
          detail="At your review time on weekdays, a reminder whose button opens the day you just traded in Trades. On Friday it adds the week’s summary."
        />
        <label className="qs-inline">
          Review time · Chicago
          <input
            className="qs-input"
            type="time"
            disabled={disabled || !prefs.daily}
            value={prefs.clock}
            onChange={(e) => {
              if (e.target.value) preference({ clock: e.target.value })
            }}
          />
        </label>
        <Toggle
          name="spoken"
          label="Read reminders aloud"
          disabled={disabled}
          detail={
            cloud
              ? 'Enable a voice under Voice first. A cloud voice sends reminder text to OpenAI and incurs API costs.'
              : 'Enable a voice under Voice first. George and installed Windows voices read reminders on this PC.'
          }
        />
      </section>
      <section className="qs-card">
        <h3>Trading reminders</h3>
        <Toggle
          name="coach"
          label="Prompt me to pause"
          disabled={disabled}
          detail="Based on scored trades in your journal. Set a threshold to 0 to disable it. It also says when your last two trades today share a mistake tag, with today’s page in Trades."
        />
        <div className="qs-pair">
          {(['limit', 'streak'] as const).map((key) => {
            const max = key === 'limit' ? 1000 : 50
            return (
              <label className="qs-field" key={key}>
                {key === 'limit' ? 'Trades in a day' : 'Consecutive losses'}
                <input
                  className="qs-input"
                  type="number"
                  min={0}
                  max={max}
                  step={1}
                  disabled={disabled || !prefs.coach}
                  value={prefs[key]}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => preference({ [key]: Math.min(max, Math.max(0, Math.trunc(e.target.valueAsNumber || 0))) })}
                />
              </label>
            )
          })}
        </div>
        <Toggle
          name="watchTime"
          label="Historical performance by hour"
          disabled={disabled}
          detail={`Remind me when the hour with my best average starts, only if it led on my older trades and held up on my latest ${Math.round(HELD_OUT_SHARE * 100)}% of days, with ${MIN_SAMPLE} or more trades each. Past results can change.`}
        />
        <label className="qs-field">
          Plan for setup reviews
          <textarea
            className="qs-input"
            rows={3}
            maxLength={260}
            value={prefs.plan}
            onChange={(e) => preference({ plan: e.target.value })}
            placeholder="Check the higher timeframe, entry trigger and invalidation before acting."
          />
        </label>
      </section>
    </>
  )
}

const maxFact = 20_000
const kinds: Fact['kind'][] = ['Rule', 'Reference', 'Preference']
function Memory() {
  const facts = useQ((s) => s.facts)
  const notes = useStore((s) => s.notes)
  const choices = useMemo(
    () =>
      Object.values(notes)
        .filter((n) => !n.deletedAt && n.plainText.trim())
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [notes]
  )
  const [kind, setKind] = useState<Fact['kind']>('Rule')
  const [words, setWords] = useState('')
  const [edit, setEdit] = useState('')
  const [remove, setRemove] = useState('')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [backup, setBackup] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const archive = useRef<HTMLInputElement>(null)
  const results = facts.filter((f) => (f.kind + ' ' + f.text).toLowerCase().includes(query.trim().toLowerCase()))
  const clear = () => {
    setEdit('')
    setWords('')
    setKind('Rule')
  }
  function submit() {
    const text = words.trim()
    if (!text || text.length > maxFact) return
    if (facts.some((f) => f.text === text && f.id !== edit)) {
      setNotice('That text is already saved.')
      return
    }
    try {
      if (edit) {
        patch({ facts: facts.map((f) => (f.id === edit ? { ...f, text, kind, at: appNow() } : f)) })
        save()
      } else remember(text, kind)
      if (q().error) return
      setNotice(edit ? 'Changes saved.' : 'Saved to memory on this device.')
      clear()
      setQuery('')
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not save this item.')
    }
  }
  function open(f: Fact) {
    setEdit(f.id)
    setWords(f.text)
    setKind(f.kind)
    setRemove('')
    setNotice('')
    editor.current?.focus()
  }
  function forget(id: string) {
    patch({ facts: q().facts.filter((f) => f.id !== id) })
    save()
    if (id === edit) clear()
    setRemove('')
    setNotice(q().error || 'Removed from Q memory.')
  }
  function preview(text: string) {
    if (!text.trim()) {
      setNotice('This source has no text.')
      return
    }
    if (text.length > maxFact) {
      setNotice('Select a shorter excerpt of up to 20,000 characters and paste it here.')
      return
    }
    setWords(text)
    setKind('Reference')
    setNotice('Review the text below, then save it to memory.')
    editor.current?.focus()
  }
  async function importFile(e: ChangeEvent<HTMLInputElement>, isBackup: boolean) {
    const selected = e.target.files?.[0]
    e.target.value = ''
    if (!selected) return
    try {
      if (isBackup) {
        if (!/\.json$/i.test(selected.name) || selected.size > 32 * 1024 * 1024) throw new Error()
        restore(await selected.text())
        setBackup('Merged saved items and chat history. Current settings were kept.')
      } else {
        if (!/\.(md|txt)$/i.test(selected.name) || selected.size > 4 * maxFact) {
          setNotice('Choose a .txt or .md file with up to 20,000 characters.')
          return
        }
        const text = await selected.text()
        if (editor.current?.value) {
          setNotice('Save or discard the current draft before loading a file.')
          return
        }
        preview(text)
      }
    } catch {
      if (isBackup) setBackup('Could not merge this backup. Check the Q JSON file and available storage.')
      else setNotice('Could not read that file. Try a UTF-8 text file.')
    }
  }
  function exportFile() {
    try {
      const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' })
      const link = document.createElement('a')
      link.download = 'Q-memory-' + new Date(appNow()).toISOString().slice(0, 10) + '.json'
      link.href = URL.createObjectURL(blob)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
      setBackup('Download requested. Keep the JSON file private.')
    } catch {
      setBackup('Could not prepare the backup. Check device storage.')
    }
  }
  return (
    <>
      <section className="qs-card">
        <h3>{edit ? 'Edit memory' : 'Add to memory'}</h3>
        <p>Save a rule, a preference or a reference for Q. Importing text makes a copy here. The original stays unchanged.</p>
        {!edit && (
          <div className="qs-row">
            <select
              className="qs-input qs-note"
              aria-label="Import text from Notes"
              disabled={!choices.length || !!words}
              value=""
              onChange={(e) => {
                const note = notes[e.target.value]
                if (note) preview(note.plainText)
              }}
            >
              <option value="">{choices.length ? 'Choose from Notes' : 'No text notes yet'}</option>
              {choices.map((note) => (
                <option key={note.id} value={note.id}>
                  {noteLabel(note, 62)}
                </option>
              ))}
            </select>
            <button className="qs-btn" disabled={!!words} onClick={() => file.current?.click()}>
              <FileText size={14} /> .txt / .md
            </button>
            <input
              ref={file}
              type="file"
              aria-label="Load reference file"
              accept=".txt,.md"
              hidden
              onChange={(e) => void importFile(e, false)}
            />
          </div>
        )}
        <textarea
          ref={editor}
          className="qs-input"
          rows={4}
          aria-label="Memory text"
          maxLength={maxFact}
          placeholder="One rule I follow is…"
          value={words}
          onChange={(e) => {
            setWords(e.target.value)
            setNotice('')
          }}
        />
        <div className="qs-row">
          <select
            className="qs-input qs-note"
            aria-label="Memory type"
            value={kind}
            onChange={(e) => setKind(e.target.value as Fact['kind'])}
          >
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {(edit || words) && (
            <button
              className="qs-btn"
              onClick={() => {
                clear()
                setNotice('')
              }}
            >
              Cancel
            </button>
          )}
          <button className="qs-btn qs-primary" onClick={submit} disabled={!words.trim()}>
            {edit ? <Check size={15} /> : <Plus size={15} />} {edit ? 'Save changes' : 'Save'}
          </button>
        </div>
        {notice && (
          <p className="qs-feedback" role="status">
            {notice}
          </p>
        )}
      </section>
      <section className="qs-card">
        <div className="qs-row">
          <h3>Saved memory</h3>
          <span className="qs-counter">{facts.length}</span>
        </div>
        {facts.length > 3 && (
          <input
            className="qs-input"
            type="search"
            aria-label="Search saved items"
            placeholder="Search saved items"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {!results.length && (
          <p>{facts.length ? 'No saved items match.' : 'Use Remember in chat or add your first rule above.'}</p>
        )}
        {results.map((f) => (
          <article className="qs-fact" key={f.id}>
            <div className="qs-row">
              <span className="qs-kicker">{f.kind}</span>
              {remove === f.id ? (
                <>
                  <button className="qs-btn" onClick={() => setRemove('')}>
                    Cancel
                  </button>
                  <button className="qs-btn qs-danger" onClick={() => forget(f.id)}>
                    Forget item
                  </button>
                </>
              ) : (
                <>
                  <button className="qs-btn" disabled={!!edit || !!words} onClick={() => open(f)}>
                    <Pencil size={13} /> Edit
                  </button>
                  <button className="qs-btn" aria-label={'Forget ' + f.text.slice(0, 40)} onClick={() => setRemove(f.id)}>
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </div>
            <p>{f.text}</p>
          </article>
        ))}
      </section>
      <section className="qs-card">
        <h3>Local backup</h3>
        <p>
          The JSON file contains saved items, reminders, Q preferences and chat text, including trade details shared in chat. It
          excludes images and the Trades database. Restore merges saved items and recent chats while keeping your
          current settings.
        </p>
        <div className="qs-row">
          <button className="qs-btn" onClick={exportFile}>
            <Download size={15} /> Export JSON
          </button>
          <button className="qs-btn" onClick={() => archive.current?.click()}>
            <Upload size={15} /> Restore JSON
          </button>
          <input
            type="file"
            ref={archive}
            aria-label="Restore Q backup"
            accept=".json"
            hidden
            onChange={(e) => void importFile(e, true)}
          />
        </div>
        {backup && (
          <p className="qs-feedback" role="status">
            {backup}
          </p>
        )}
      </section>
    </>
  )
}

export default function QSettings({ status, onChange, onBack }: Props) {
  const section = useQ((s) => s.settings)
  const [listen, setListen] = useState(voiceOnOpen)
  const [problem, setProblem] = useState('')
  return (
    <section
      className="q-settings"
      aria-label="Q settings"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
      onPaste={(e) => e.stopPropagation()}
    >
      <div className="qs-row">
        <button className="qs-btn" aria-label="Back to Q" onClick={onBack}>
          <ArrowLeft size={17} />
        </button>
        <h2>Q settings</h2>
      </div>
      <nav className="qs-nav" aria-label="Settings sections">
        {sections.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-pressed={section === id} onClick={() => patch({ settings: id })}>
            <Icon size={15} />
            {label}
          </button>
        ))}
      </nav>
      {section === 'model' && (
        <>
          <div className="qs-card">
            <QProvider onChange={onChange} />
          </div>
          {/* Only under the developer setting: with no API key there is no cloud to share context with. */}
          {status.cloud && (
            <section className="qs-card">
              <h3>
                <ShieldCheck size={18} /> OpenAI context
              </h3>
              <p>
                These choices apply to OpenAI questions. Q can use local context with built-in tools and Ollama. Your prompt, recent
                messages with this model, attached charts and any tape summary go to the engine you choose.
              </p>
              <Toggle
                name="cloudStats"
                label="Include journal statistics"
                detail="Share selected performance summaries and trade context with OpenAI."
              />
              <Toggle
                name="cloudMemory"
                label="Include saved memory"
                detail="Share relevant rules, preferences, references and your review plan with OpenAI."
              />
            </section>
          )}
        </>
      )}
      {section === 'voice' && (
        <div className="qs-card">
          <label className="qs-toggle">
            <span>
              Listen when I open Q
              <small>
                Click Q or use its shortcut to speak. A pause ends the recording. Esc discards it. You can always type or tap the
                mic.
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Listen when I open Q"
              checked={listen}
              onChange={(e) => {
                try {
                  localStorage.setItem(voiceOnOpenKey, e.target.checked ? 'on' : 'off')
                  setListen(voiceOnOpen())
                  setProblem('')
                } catch {
                  setProblem('Couldn’t save the microphone setting. Check local storage.')
                }
              }}
            />
          </label>
          {problem && <span role="alert">{problem}</span>}
          <VoicePicker status={status} />
        </div>
      )}
      {section === 'memory' && <Memory />}
      {section === 'reminders' && <Reminders cloud={status.cloud} />}
    </section>
  )
}
