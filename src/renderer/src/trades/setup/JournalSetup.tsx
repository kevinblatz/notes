/**
 * STUB (shell). Stage B3 "Setup" replaces this file; the name and the props are the contract.
 *
 * Journal setup (spec 6.8): one wide sheet with the sections Accounts, Groups, My rules, Lists,
 * Times, You. The shell shows it while the store's `setup` names a section (`openSetup(section)`,
 * `closeSetup()`); it opens on `section`. Changes go through `saveConfig`. It fills
 * <WideSheet title="Journal setup" onClose={closeSetup} testId="journal-setup">.
 */
import '../../styles/trades-setup.css'
import { closeSetup } from '../actions'
import type { SetupSection } from '../store'
import { WideSheet } from '../ui/WideSheet'

export interface JournalSetupProps {
  section: SetupSection
}

export function JournalSetup({ section }: JournalSetupProps) {
  return (
    <WideSheet title="Journal setup" onClose={closeSetup} testId="journal-setup">
      <p className="setting-help" data-section={section}>
        Accounts, groups, rules, lists and times will be set up here.
      </p>
    </WideSheet>
  )
}
