/**
 * Saved views as changes to the journal's config (pure; LogView passes them to `saveConfig`).
 * A view is the lens plus the arrangement. Built-in views are never changed here.
 */
import type { JournalConfig, SavedView } from '@shared/trades/types'

export const MAX_VIEW_NAME = 80

/** A name as it is stored: one line, trimmed, capped. */
export function viewName(typed: string): string {
  return typed.replace(/\s+/g, ' ').trim().slice(0, MAX_VIEW_NAME)
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/**
 * "Save this view": the lens and arrangement showing, under `name`. Saving under the name of a
 * view of his own replaces that view (so a view can be brought up to date); `id` is used for a new one.
 */
export function withSavedView(config: JournalConfig, typed: string, id: string): JournalConfig {
  const name = viewName(typed)
  if (name === '') return config
  const existing = config.views.find((view) => !view.builtIn && sameName(view.name, name))
  const view: SavedView = { id: existing?.id ?? id, name, lens: config.ui.lens, arrangement: config.ui.arrangement, builtIn: false }
  const views = existing ? config.views.map((each) => (each.id === view.id ? view : each)) : [...config.views, view]
  return { ...config, views, ui: { ...config.ui, activeViewId: view.id } }
}

/** A new name for one of his own views. Nothing changes for a built-in view, an empty name, or the same name. */
export function withRenamedView(config: JournalConfig, id: string, typed: string): JournalConfig {
  const name = viewName(typed)
  const view = config.views.find((each) => each.id === id)
  if (!view || view.builtIn || name === '' || name === view.name) return config
  return { ...config, views: config.views.map((each) => (each.id === id ? { ...each, name } : each)) }
}

/** Remove one of his own views. What is showing stays as it is; it just no longer has that name. */
export function withoutView(config: JournalConfig, id: string): JournalConfig {
  const view = config.views.find((each) => each.id === id)
  if (!view || view.builtIn) return config
  return { ...config, views: config.views.filter((each) => each.id !== id), ui: config.ui.activeViewId === id ? { ...config.ui, activeViewId: null } : config.ui }
}

/** Put a removed view back where it was (the Undo of the toast). */
export function withRestoredView(config: JournalConfig, view: SavedView, at: number): JournalConfig {
  if (config.views.some((each) => each.id === view.id)) return config
  const views = [...config.views]
  views.splice(Math.max(0, Math.min(at, views.length)), 0, view)
  return { ...config, views }
}
