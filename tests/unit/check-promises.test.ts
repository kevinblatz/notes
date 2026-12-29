/**
 * The check for promises nobody waits for (scripts/check-promises.mjs, part of `npm run typecheck`):
 * what it names, and what it lets be. Run on a small made-up project.
 */
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { tempDir } from './helpers'

const HEAD = `declare function save(): Promise<void>
declare function plain(): void
declare const ok: boolean
export {}
`

function check(body: string): { code: number | null; said: string } {
  const dir = tempDir()
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2023', module: 'ESNext', strict: true, noEmit: true, types: [] }, include: ['*.ts'] }))
  writeFileSync(join(dir, 'made.ts'), HEAD + body)
  const run = spawnSync(process.execPath, [resolve('scripts/check-promises.mjs'), 'tsconfig.json'], { cwd: dir, encoding: 'utf8' })
  return { code: run.status, said: run.stdout + run.stderr }
}

it('names every promise that is left alone, with its place', () => {
  const alone = [
    'save()',
    'ok && save()',
    'ok ? save() : plain()',
    'plain(), save()',
    'save().then(() => undefined)',
    'save().finally(() => undefined)',
    ';[1].forEach(() => { save() })',
    'if (ok) (save())'
  ]
  const { code, said } = check(alone.join('\n'))
  expect(code).toBe(1)
  const places = [...said.matchAll(/made\.ts:(\d+)/g)].map((match) => Number(match[1]) - HEAD.split('\n').length)
  expect(places).toEqual(alone.map((_, index) => index))
})

it('lets be one that is awaited, kept, caught, or left with a void', () => {
  const { code, said } = check(`await save()
void save()
save().catch(() => undefined)
save().then(() => undefined, () => undefined)
save().catch(() => undefined).finally(() => undefined)
const kept = save()
let later: Promise<void> | null = null
later = save()
await Promise.all([kept, later, save()])
const pass = (): Promise<void> => save()
ok ? void pass() : plain()
plain()
`)
  expect(said).toContain('Every promise has somebody waiting for it (1 files).')
  expect(code).toBe(0)
})
