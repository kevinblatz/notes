import { navigate } from '../memory'
export type Panel = 'home' | 'replay' | 'machine' | 'matches' | 'scenarios' | 'behavior' | 'prices' | 'moments'
export type LabRoute = { panel: Panel; query?: string; image?: string; entryId?: string; excludeId?: string; at?: number }
export const panelNames: Record<Panel, string> = {
  home: 'Lab',
  replay: 'Session replay',
  machine: 'Time Machine',
  matches: 'Similar setups',
  scenarios: 'What if',
  behavior: 'Behavior',
  prices: 'Price history',
  moments: 'Decisions'
}
export function goLab(panel: Panel = 'home', extras: Omit<LabRoute, 'panel'> = {}) {
  navigate('lab', { lab: { panel, ...extras } })
}
