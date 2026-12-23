import { randomUUID } from 'node:crypto'
import { app, dialog, ipcMain, protocol, type WebContents } from 'electron'
import { z } from 'zod'
import { TRADE_VIDEO_CHANNEL, TRADE_VIDEO_SCHEME } from '@shared/qTradeVideo'
import { isRowId } from '@shared/trades/sanitize'
import { TradeVideoStore, VideoError, videoExtensions, type VideoOwner } from './qTradeVideoStore'
import type { VideoLink } from './store/backup'
import type { Library } from './store/library'
import type { WindowManager } from './windowManager'

const entryId = z.string().max(64).refine(isRowId)
const id = z.uuid()
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list'), entryId }),
  z.strictObject({ action: z.literal('pick'), entryId, replaceId: id.optional() }),
  z.strictObject({ action: z.literal('play'), entryId, id }),
  z.strictObject({ action: z.literal('unlink'), entryId, id }),
  z.strictObject({ action: z.literal('move'), entryId, toId: entryId }),
  z.strictObject({ action: z.literal('release'), url: z.string().max(100) })
])
const denied = () => new VideoError('Video request refused.')
const busy = () => new VideoError('Finish opening the other video first.')
interface Grant {
  owner: VideoOwner
  id: string
  sender: WebContents
  stop: AbortController
}

export function installTradeVideos(manager: WindowManager, library: Library) {
  const store = new TradeVideoStore(app.getPath('userData'))
  const grants = new Map<string, Grant>()
  let active = 0
  let pending = 0
  let choosing = false
  const owner = (entryId: string): VideoOwner => {
    const entry = library.db.getEntry(entryId)
    if (!entry || entry.deletedAt !== null || entry.data.draft || entry.data.kind !== 'trade') throw denied()
    return { id: entry.id, createdAt: entry.createdAt }
  }
  function revoke(url: string) {
    const grant = grants.get(url)
    if (grant) {
      grants.delete(url)
      grant.stop.abort()
    }
  }
  function revokeClip(id: string) {
    for (const [url, grant] of grants) if (grant.id === id) revoke(url)
  }
  app.on('quit', () => {
    for (const url of grants.keys()) revoke(url)
    store.close()
  })

  // The scheme accepts only short-lived capabilities minted by the trusted
  // journal frame. No request parameter is interpreted as a disk location.
  protocol.handle(TRADE_VIDEO_SCHEME, async (request) => {
    try {
      const grant = grants.get(request.url)
      if (
        !grant ||
        grant.sender.isDestroyed() ||
        grant.sender !== manager.window?.webContents ||
        !manager.isTrustedFrameUrl(grant.sender.mainFrame.url) ||
        owner(grant.owner.id).createdAt !== grant.owner.createdAt
      )
        throw denied()
      if (active >= 8) return new Response(null, { status: 429 })
      const signal = AbortSignal.any([request.signal, grant.stop.signal])
      active++
      let finished = false
      return await store.stream(grant.owner, grant.id, request, signal, () => {
        if (!finished) active--
        finished = true
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  ipcMain.handle(TRADE_VIDEO_CHANNEL, async (event, payload: unknown) => {
    const sender = event.sender
    const frame = event.senderFrame
    const valid = () =>
      !!frame &&
      !frame.isDestroyed() &&
      !sender.isDestroyed() &&
      sender === manager.window?.webContents &&
      frame === sender.mainFrame &&
      manager.isTrustedFrameUrl(frame.url)
    if (!valid() || pending >= 8) return { ok: false, message: denied().message }
    pending++
    try {
      const input = command.parse(payload)
      if (input.action === 'release') {
        revoke(input.url)
        return { ok: true }
      }
      if (input.action === 'move') {
        // A said-only entry linked by hand to the trade his file brought: the link has already put
        // it in the Trash, so only the trade it goes to must be live. Never to or from a non-trade.
        const from = library.db.getEntry(input.entryId)
        if (!from || from.data.draft || from.data.kind !== 'trade') throw denied()
        const moved = store.move({ id: from.id, createdAt: from.createdAt }, owner(input.toId))
        for (const clip of moved) revokeClip(clip)
        return { ok: true, value: moved.length }
      }
      const entry = owner(input.entryId)
      if (input.action === 'list') return { ok: true, value: store.list(entry) }
      const win = manager.window
      if (!win || !manager.isShown()) throw denied()
      const current = () => valid() && manager.isShown() && owner(entry.id).createdAt === entry.createdAt
      switch (input.action) {
        case 'pick': {
          if (choosing) throw busy()
          choosing = true
          try {
            const picked = await dialog.showOpenDialog(win, {
              title: input.replaceId ? 'Relink trade video' : 'Link a video to this trade',
              buttonLabel: input.replaceId ? 'Relink video' : 'Link video',
              properties: ['openFile', 'dontAddToRecent'],
              // The one place that says what plays (an MP4 or a WebM does on any PC, the rest by their codec).
              filters: [{ name: 'Videos (MP4, MOV, M4V, MKV, WebM)', extensions: videoExtensions }]
            })
            if (picked.canceled || !picked.filePaths[0]) return { ok: true, value: null }
            if (!current()) throw denied()
            const item = await store.link(entry, picked.filePaths[0], input.replaceId, current)
            if (input.replaceId) revokeClip(input.replaceId)
            return { ok: true, value: item }
          } finally {
            choosing = false
          }
        }
        case 'unlink':
          store.unlink(entry, input.id)
          revokeClip(input.id)
          return { ok: true }
        case 'play': {
          await store.check(entry, input.id)
          if (!current()) throw denied()
          // Avoid unbounded grants if a player disappears without unmounting.
          while (grants.size >= 8) revoke(grants.keys().next().value!)
          const url = TRADE_VIDEO_SCHEME + '://local/' + randomUUID()
          const stop = new AbortController()
          grants.set(url, { sender, owner: entry, id: input.id, stop })
          const done = () => revoke(url)
          sender.once('destroyed', done)
          sender.once('did-start-loading', done)
          stop.signal.addEventListener(
            'abort',
            () => {
              sender.off('destroyed', done)
              sender.off('did-start-loading', done)
            },
            { once: true }
          )
          return { ok: true, value: url }
        }
      }
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof VideoError ? error.message : 'Could not access that video. Check the file and its permissions.'
      }
    } finally {
      pending--
    }
  })

  const exists = (entry: VideoOwner) => library.db.getEntry(entry.id)?.createdAt === entry.createdAt
  /** Every link, for the copy a Replace makes of what was here (store/backup.ts). None when they cannot be read: the copy is made all the same. */
  function videoLinks(): VideoLink[] {
    try {
      return store.links()
    } catch {
      return []
    }
  }
  /** The links such a copy has, for the trades that are here again. */
  function putVideoLinksBack(links: VideoLink[]) {
    try {
      store.putBack(links, exists)
    } catch {
      console.warn('Could not bring back local video links.')
    }
  }
  function purgeVideoLinks(ids: string[] | 'all') {
    try {
      for (const [url, grant] of grants) if (!exists(grant.owner)) revoke(url)
      store.forgetPurged(ids, exists)
    } catch {
      // The journal has already committed its purge. A sidecar failure must
      // never report that a permanently deleted trade could be restored.
      console.warn('Could not clean up local video links.')
    }
  }
  return { purgeVideoLinks, videoLinks, putVideoLinksBack }
}
