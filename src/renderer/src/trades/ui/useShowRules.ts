/**
 * Whether his rules (the plan) are shown at all (DAY.md 3: `profile.trackRules`). False or
 * missing: nothing about the plan is drawn anywhere, in any view. A view asks this once and
 * leaves the plan's rows, columns, tints and filters out when it is false.
 */
export { useShowRules } from '../select'
