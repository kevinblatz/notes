/**
 * A false OneDrive for the tests of the sync: each computer has its own copy of the folder, and
 * what one puts in it comes to the others late, in any order, cut short at first, twice under
 * another name, or not for a long time.
 */
import { createHash } from 'node:crypto'
import { dirname, join, relative } from 'node:path'
import { disk } from './guard'

const hash = (bytes: Uint8Array): string => createHash('sha1').update(bytes).digest('hex')

interface Coming {
  rel: string
  /** Null: it was removed there. */
  bytes: Buffer | null
  /** Rounds of the cloud it is still kept back. */
  held: number
  cut: boolean
}

interface Client {
  root: string
  known: Map<string, string>
  seen: Map<string, string>
  coming: Coming[]
  away: boolean
}

export interface Weather {
  /** How likely what waits is brought now. */
  brings: number
  /** How likely it is brought in some odd way. */
  odd: number
}
export const FAIR: Weather = { brings: 1, odd: 0 }

export class Cloud {
  private readonly there = new Map<string, Buffer>()
  private readonly clients = new Map<string, Client>()

  /** `first`: what is brought at once, before the rest. */
  join(root: string, already = false): void {
    disk.mkdirSync(root, { recursive: true })
    const client: Client = { root, known: new Map(), seen: new Map(), coming: [], away: false }
    for (const [rel, bytes] of this.there) client.coming.push({ rel, bytes, held: 0, cut: false })
    this.clients.set(root, client)
    if (already) this.bring(client, FAIR, () => 0)
  }

  leave(root: string): void {
    this.clients.delete(root)
  }

  away(root: string, away: boolean): void {
    this.clients.get(root)!.away = away
  }

  /** Everything in it that the cloud carries: OneDrive leaves .tmp files alone. */
  files(root: string): string[] {
    const walk = (dir: string): string[] =>
      disk.existsSync(dir) ? disk.readdirSync(dir, { withFileTypes: true }).flatMap((item) => (item.isDirectory() ? walk(join(dir, item.name)) : item.name.endsWith('.tmp') ? [] : [relative(root, join(dir, item.name)).replaceAll('\\', '/')])) : []
    return walk(root)
  }

  step(weather: Weather, roll: () => number): void {
    for (const client of this.clients.values()) if (!client.away) this.take(client)
    for (const client of this.clients.values()) if (!client.away) this.bring(client, weather, roll)
  }

  /** Nothing is on its way any more. */
  get still(): boolean {
    return [...this.clients.values()].every((client) => client.coming.length === 0)
  }

  /** What is new, changed or gone in one computer's folder. */
  private take(client: Client): void {
    const here = new Set(this.files(client.root))
    for (const rel of here) {
      const path = join(client.root, rel)
      const stat = disk.statSync(path)
      const mark = `${stat.size}/${stat.mtimeMs}/${stat.ino}`
      if (client.seen.get(rel) === mark) continue
      client.seen.set(rel, mark)
      const bytes = disk.readFileSync(path)
      const now = hash(bytes)
      const known = client.known.get(rel)
      if (known === now) continue
      const other = this.there.get(rel)
      client.known.set(rel, now)
      if (other && hash(other) === now) {
        client.coming = client.coming.filter((item) => item.rel !== rel)
        continue
      }
      if (other && known !== hash(other)) {
        // Two computers wrote one name: the later one keeps its file under another.
        const copy = rel.replace(/(\.[^./]*)?$/, '-HISMAC$1')
        disk.renameSync(path, join(client.root, copy))
        this.write(client, rel, other)
        client.coming = client.coming.filter((item) => item.rel !== rel)
        this.write(client, copy, bytes)
        this.send(client, copy, bytes)
        continue
      }
      this.send(client, rel, bytes)
    }
    for (const rel of [...client.known.keys()]) {
      if (here.has(rel)) continue
      client.known.delete(rel)
      client.seen.delete(rel)
      if (!this.there.delete(rel)) continue
      for (const other of this.clients.values()) {
        if (other === client) continue
        other.coming = other.coming.filter((item) => item.rel !== rel)
        if (other.known.has(rel)) other.coming.push({ rel, bytes: null, held: 0, cut: false })
      }
    }
  }

  private send(from: Client, rel: string, bytes: Buffer): void {
    this.there.set(rel, bytes)
    for (const other of this.clients.values()) {
      if (other === from) continue
      other.coming = other.coming.filter((item) => item.rel !== rel)
      other.coming.push({ rel, bytes, held: 0, cut: false })
    }
  }

  private write(client: Client, rel: string, bytes: Buffer): void {
    const path = join(client.root, rel)
    disk.mkdirSync(dirname(path), { recursive: true })
    disk.writeFileSync(path, bytes)
    const stat = disk.statSync(path)
    client.known.set(rel, hash(bytes))
    client.seen.set(rel, `${stat.size}/${stat.mtimeMs}/${stat.ino}`)
  }

  private bring(client: Client, weather: Weather, roll: () => number): void {
    const later: Coming[] = []
    for (const item of client.coming.sort(() => roll() - 0.5)) {
      if (weather !== FAIR && (item.held-- > 0 || roll() > weather.brings)) {
        later.push(item)
        continue
      }
      if (item.bytes === null) {
        disk.rmSync(join(client.root, item.rel), { force: true })
        client.known.delete(item.rel)
        client.seen.delete(item.rel)
        continue
      }
      const odd = roll() < weather.odd ? roll() : 1
      if (odd < 0.35 && !item.cut) {
        this.write(client, item.rel, item.bytes.subarray(0, Math.floor(item.bytes.length * roll())))
        later.push({ ...item, cut: true })
      } else if (odd < 0.6) later.push({ ...item, held: 2 + Math.floor(roll() * 12) })
      else {
        if (odd < 0.85) this.write(client, item.rel.replace(/(\.[^./]*)?$/, odd < 0.68 ? ' (1)$1' : odd < 0.77 ? '-HISMAC$1' : ' (conflicted copy)$1'), roll() < 0.5 ? item.bytes : item.bytes.subarray(0, 40))
        this.write(client, item.rel, item.bytes)
      }
    }
    client.coming = later
  }
}
