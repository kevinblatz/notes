/**
 * What Journal setup stores for the import (trades/setup/model.ts): the fee per side of a market,
 * "my usual stop", and an account's names in imported files. Each goes when it is emptied, as the
 * sanitiser stores it.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { JournalConfig } from '@shared/trades/types'
import { withFee, withoutPlatformId, withUsualStop } from '../../../src/renderer/src/trades/setup/model'

const base = (): JournalConfig => defaultJournalConfig('America/Chicago', Date.UTC(2026, 10, 20))

describe('fees per contract, per side', () => {
  it('sets a market’s fee in cents, keeps the others, and survives the sanitiser', () => {
    const one = withFee(base(), 'MES', 62)
    const two = withFee(one, 'NQ', 214)
    expect(two.profile.feePerSide).toEqual({ MES: 62, NQ: 214 })
    expect(sanitizeJournalConfig(two).profile.feePerSide).toEqual({ MES: 62, NQ: 214 })
  })

  it('an emptied box takes the market out, and the last one takes the setting with it', () => {
    const two = withFee(withFee(base(), 'MES', 62), 'ES', 250)
    expect(withFee(two, 'ES', null).profile.feePerSide).toEqual({ MES: 62 })
    expect('feePerSide' in withFee(withFee(two, 'ES', null), 'MES', null).profile).toBe(false)
  })

  it('reads a fee typed with a minus as the fee, and holds it to the most a fee may be', () => {
    expect(withFee(base(), 'MES', -62).profile.feePerSide).toEqual({ MES: 62 })
    expect(withFee(base(), 'MES', 9_999_999).profile.feePerSide).toEqual({ MES: 5000 })
  })
})

describe('my usual stop', () => {
  it('is kept per family in hundredths of a point, and goes when both are emptied', () => {
    const sp = withUsualStop(base(), 'sp', 400)
    expect(sp.profile.usualStop).toEqual({ sp: 400, nq: null })
    const both = withUsualStop(sp, 'nq', 1500)
    expect(sanitizeJournalConfig(both).profile.usualStop).toEqual({ sp: 400, nq: 1500 })
    expect(withUsualStop(both, 'sp', null).profile.usualStop).toEqual({ sp: null, nq: 1500 })
    expect('usualStop' in withUsualStop(withUsualStop(both, 'sp', null), 'nq', 0).profile).toBe(false)
  })
})

describe('an account’s names in imported files', () => {
  it('takes one name off, drops the field with the last, and leaves other accounts alone', () => {
    const config: JournalConfig = {
      ...base(),
      accounts: [
        { id: 'acct-00000001', name: 'Eval 1', firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, platformIds: ['APEX-000000-01', 'APEX-OLD-01'] },
        { id: 'acct-00000002', name: 'Eval 2', firm: '', kind: 'evaluation', sizeCents: null, color: 'violet', archived: false, platformIds: ['APEX-000000-02'] }
      ]
    }
    const one = withoutPlatformId(config, 'acct-00000001', 'APEX-OLD-01')
    expect(one.accounts[0]!.platformIds).toEqual(['APEX-000000-01'])
    expect(one.accounts[1]).toBe(config.accounts[1])
    const none = withoutPlatformId(one, 'acct-00000001', 'APEX-000000-01')
    expect('platformIds' in none.accounts[0]!).toBe(false)
    expect(withoutPlatformId(config, 'acct-00000001', 'no-such-name')).toBe(config)
    expect(withoutPlatformId(config, 'no-such-account', 'APEX-000000-01')).toBe(config)
  })
})
