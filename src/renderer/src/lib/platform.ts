/** The window's side of shared/platform.ts: which computer this is, and the words that go with it. */
import { formatAccelerator } from '@shared/accelerator'
import { macKeys } from '@shared/platform'

export const MAC = typeof document !== 'undefined' && navigator.platform.startsWith('Mac')
/** A line that names keys, as he reads it here. */
export const keys = (text: string): string => (MAC ? macKeys(text) : text)
export const hotkeyText = (accelerator: string): string => formatAccelerator(accelerator, MAC)
/** "It runs on this PC." */
export const HERE = MAC ? 'this Mac' : 'this PC'
