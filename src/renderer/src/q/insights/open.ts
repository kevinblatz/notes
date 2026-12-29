/**
 * The way to "What you let go" (LetGo.tsx) from outside the page: the morning reminder and the line under the week.
 * Counted, so that the page goes there once each time, also when it is open already.
 */
import { create } from 'zustand'
import { switchTab } from '../../state/actions'
import { navigate } from '../memory'

export const useLetGoAsked = create(() => ({ asked: 0, shown: 0 }))
export const askForLetGo = (): void => useLetGoAsked.setState((s) => ({ asked: s.asked + 1 }))
/** The page is there and has gone to it. */
export const letGoShown = (): void => useLetGoAsked.setState((s) => ({ shown: s.asked }))

export async function openLetGo(): Promise<void> {
  askForLetGo()
  navigate('insights', { query: '' })
  await switchTab('q')
}
