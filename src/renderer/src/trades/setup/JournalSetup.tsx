/**
 * Journal setup (spec 6.8): one wide sheet with the sections Accounts, Groups, My rules, Lists,
 * Times, You. The shell shows it while the store's `setup` names a section (`openSetup(section)`,
 * `closeSetup()`); it opens on `section`, and the section he moves to is kept there while the
 * sheet is open. Every change is saved as it is made (save.ts): there is no Save button, only
 * one quiet line saying the last change is stored.
 *
 * The sections are a list on the left from 720 px and a row of tabs above them below that; both
 * are the same tablist (↑ ↓ ← → Home End move along it).
 */
import { Check } from 'lucide-react'
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import '../../styles/trades-setup.css'
import { closeSetup, openSetup } from '../actions'
import { SETUP_SECTIONS, type SetupSection } from '../store'
import { WideSheet } from '../ui/WideSheet'
import { AccountsSection } from './Accounts'
import { GroupsSection } from './Groups'
import { ListsSection } from './Lists'
import { RulesSection } from './Rules'
import { resetSaveStatus, useSetupSave } from './save'
import { TimesSection } from './Times'
import { YouSection } from './You'

export interface JournalSetupProps {
  section: SetupSection
}

export const SECTION_NAMES: Record<SetupSection, string> = { accounts: 'Accounts', groups: 'Groups', rules: 'My rules', lists: 'Lists', times: 'Times', you: 'You' }

function SavedLine() {
  const status = useSetupSave((s) => s.status)
  return (
    <p className={`setup-saved is-${status}`} role="status" data-testid="setup-saved" data-status={status}>
      {status === 'saved' ? (
        <>
          <Check size={13} aria-hidden="true" />
          Saved
        </>
      ) : status === 'failed' ? (
        'Not saved'
      ) : status === 'saving' ? (
        'Saving…'
      ) : (
        'Changes save as you make them'
      )}
    </p>
  )
}

function SectionTabs({ section }: { section: SetupSection }) {
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const at = SETUP_SECTIONS.indexOf(section)
    const next =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? at + 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? at - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? SETUP_SECTIONS.length - 1
              : null
    if (next === null) return
    event.preventDefault()
    const target = SETUP_SECTIONS[(next + SETUP_SECTIONS.length) % SETUP_SECTIONS.length]!
    openSetup(target)
    event.currentTarget.querySelector<HTMLElement>(`[data-section="${target}"]`)?.focus()
  }
  return (
    <div className="setup-tabs" role="tablist" aria-label="Sections" data-testid="setup-tabs" onKeyDown={onKeyDown}>
      {SETUP_SECTIONS.map((each) => (
        <button
          key={each}
          type="button"
          role="tab"
          id={`setup-tab-${each}`}
          aria-selected={each === section}
          aria-controls="setup-panel"
          tabIndex={each === section ? 0 : -1}
          className={`setup-tab${each === section ? ' is-selected' : ''}`}
          data-section={each}
          data-testid={`setup-tab-${each}`}
          onClick={() => openSetup(each)}
        >
          {SECTION_NAMES[each]}
        </button>
      ))}
    </div>
  )
}

function Section({ section }: { section: SetupSection }) {
  switch (section) {
    case 'accounts':
      return <AccountsSection />
    case 'groups':
      return <GroupsSection />
    case 'rules':
      return <RulesSection />
    case 'lists':
      return <ListsSection />
    case 'times':
      return <TimesSection />
    case 'you':
      return <YouSection />
  }
}

export function JournalSetup({ section }: JournalSetupProps) {
  const panel = useRef<HTMLDivElement>(null)
  // Each time the sheet opens it starts quiet: "Saved" speaks of changes made this time.
  useEffect(() => {
    resetSaveStatus()
    // The keyboard starts on the section it opened on (the sheet's own focus goes to Close
    // first; this runs just after it), so Tab leads straight into that section.
    queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="journal-setup"] .setup-tab.is-selected')?.focus({ preventScroll: true }))
  }, [])
  // A new section starts at its top.
  useEffect(() => {
    panel.current?.closest('.sheet-body')?.scrollTo({ top: 0 })
  }, [section])

  return (
    <WideSheet title="Journal setup" onClose={closeSetup} testId="journal-setup">
      <div className="setup" data-section={section}>
        <nav className="setup-nav" aria-label="Journal setup">
          <SectionTabs section={section} />
          <SavedLine />
        </nav>
        <div ref={panel} className="setup-panel" id="setup-panel" role="tabpanel" aria-labelledby={`setup-tab-${section}`} data-testid="setup-section" data-section={section}>
          <Section section={section} />
        </div>
      </div>
    </WideSheet>
  )
}
