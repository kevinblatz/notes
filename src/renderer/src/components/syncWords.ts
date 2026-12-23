/** What the "Sync computers" panel says about how it stands (SyncPanel.tsx). */
import type { SyncPeer, SyncState, SyncTrouble } from '@shared/sync/types'

const NAMES = ['OneDrive', 'iCloud Drive', 'Google Drive', 'Dropbox']
/** On his other computer the same button is there only for a place both find by themselves. */
const isKnown = (name: string): boolean => NAMES.some((known) => name.startsWith(known))

const pictures = (count: number): string => (count > 0 ? `: ${count.toLocaleString('en-US')} ${count === 1 ? 'picture' : 'pictures'} to go.` : '…')

/** "2:41 PM", with its day when that is not today. */
function lastChange(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const day = (moment: number): string => new Date(moment).toDateString()
  return day(at) === day(now) ? time : `${new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`
}

/** "Mac", "Mac and your PC". */
export const list = (names: string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and your ${names[names.length - 1]}`)

export function troubleWords(trouble: SyncTrouble, place: string, other: string): string {
  if (trouble === 'older-app') return 'Update Trading Notes on this computer. Your other one has a newer version, and until then nothing new comes from it.'
  if (trouble === 'not-arriving') return `What you write here hasn't reached your ${other} for a day. Check that ${place} is running on both computers and has room.`
  if (trouble === 'not-allowed') return `Your Mac doesn't let Trading Notes into ${place}. Open System Settings, Privacy & Security, Files & Folders, Trading Notes, and turn ${place} on. What you write is safe on this computer.`
  if (trouble === 'full') return `${place} is full. What you write is safe on this computer and goes over when there is room.`
  return `${place} can't be reached. What you write is safe on this computer and goes over when it's back.`
}

/** How it stands, in a sentence or two. */
export function syncWords(state: SyncState, now: number): string[] {
  const place = state.place?.name ?? 'The folder'
  const said: string[] = []
  const working = state.working
  if (state.peers.length > 0) {
    const names = (those: SyncPeer[]): string => list(those.map((peer) => peer.name))
    const [stopped, behind] = [state.peers.filter((peer) => peer.stopped), state.peers.filter((peer) => peer.behind && !peer.stopped)]
    const calm = !working && !state.trouble
    const same = calm && !state.checking && !state.waiting && !state.unsent && stopped.length + behind.length === 0
    const last = (peer: SyncPeer): string => `Last change from ${state.peers.length === 1 && same ? 'it' : `your ${peer.name}`}: ${lastChange(peer.lastTakenAt!, now)}.`
    if (same) said.push(`Same as your ${names(state.peers)}.`)
    else if (calm) {
      if (state.waiting) said.push(`Something new from your ${names(state.peers)} comes in when you pause.`)
      else if (state.checking) said.push(`Looking in ${place} for what is new…`)
      else if (state.unsent) said.push(`What you just wrote goes to ${place} in a moment.`)
      if (stopped.length > 0) said.push(`Syncing is stopped on your ${names(stopped)}. What you write waits in ${place} until you turn it on there again.`)
      if (behind.length > 0 && !state.unsent) said.push(`What you wrote is in ${place}. Your ${names(behind)} takes it in when Trading Notes is open there.`)
    }
    if (working?.way !== 'in') said.push(...state.peers.filter((peer) => peer.lastTakenAt !== null).map(last))
  } else if (!working && !state.trouble && (state.checking || state.unsent)) {
    said.push(state.checking ? `Looking in ${place}…` : `Your notes go to ${place} in a moment.`)
  } else if (!working && !state.trouble) {
    said.push(`Your notes are in ${place} now. On your other computer: gear, Sync computers, ${isKnown(place) ? `Use ${place}` : 'Choose another folder, and pick this same one'}.`)
    if (isKnown(place)) said.push(`The first time, ${place} needs a few minutes to carry them over. Its icon shows when it's done.`)
  }
  if (working?.way === 'in') said.unshift(`Bringing in your ${working.from ?? 'other computer'}'s notes${pictures(working.pictures)}`)
  if (working?.way === 'out') said.unshift(`Putting your notes in ${place}${pictures(working.pictures)}`)
  return said
}
