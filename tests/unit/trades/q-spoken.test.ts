import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { parseSpeech, speechCorrections } from '../../../src/renderer/src/q/capture/spoken'
import { thought } from '../../../src/renderer/src/q/capture/thought'

describe('Spoken journal commands', () => {
  it.each(['Hey Q, log a trade.', 'Hey log this trade', 'Q. Log.', 'Hey, Cue, please record my trade!'])(
    'leaves a cue without details empty: %s',
    (raw) => {
      expect(parseSpeech(raw, false)).toEqual({ kind: 'log', body: '' })
    }
  )
  it.each(['-$500, long MES.', '-.25R short ES', '+$72.30 on MNQ', '.5R, MES', 'Long MES at 6,902.25. Stop -2.5 points.'])(
    'retains signs, decimal points and prices: %s',
    (body) => {
      expect(parseSpeech('Hey Q, log a trade: ' + body, false)).toEqual({ kind: 'log', body })
    }
  )
  it.each(['', '[BLANK_AUDIO]', '(music)', 'Thank you for watching.', 'You.', 'Q, um...'])(
    'drops silence and common standalone transcription artifacts: %s',
    (raw) => {
      expect(parseSpeech(raw, true)).toEqual({ kind: 'empty', body: '' })
    }
  )
  it.each([
    'How do I log a trade',
    'Hey Q, log a trade?',
    'Can you explain a short MES',
    'I just took a long MES. Should I exit',
    'I want to take a long on MES',
    'I just took a walk',
    'I did not take a long MES',
    "Don't log this trade, short NQ",
    'Log in to my account',
    'What if I took a long',
    'Explain order blocks',
    'Q, long or short?',
    'Log a trade if I go long MES',
    'I was grocery shopping',
    'I stopped by Target',
    "I haven't entered MES yet",
    "I won't enter short NQ",
    'I was watching for the sweep',
    'Never mind',
    'I should have taken a long',
    'I am going to enter MES',
    'Hey Q, review my last trade',
    'How is the weather'
  ])('does not journal questions, plans, cancellations or conversation: %s', (raw) => {
    for (const followup of [true, false]) expect(parseSpeech(raw, followup).kind).toBe('ask')
  })
  it('handles repeated cues while preserving the entire report', () => {
    expect(parseSpeech('HeyQ log a trade, Hey Q, log this trade, long MES at 9:42.', false)).toEqual({
      kind: 'log',
      body: 'long MES at 9:42.'
    })
    expect(parseSpeech('HeyQ log a trade, log a trade, what was my last entry on MES', true).kind).toBe('ask')
  })
  it.each([
    ['HeyQ log a trade, ', 'went long MES at 942 after the London low sweep.'],
    ['Log a trade, ', 'short M and Q at 10.05 after a fair value gap.'],
    ['Log a trade, ', 'short MNQ at 10.05 after a fair value gap.']
  ])('retains ambiguous clock or price transcripts: %s%s', (cue, body) => {
    expect(parseSpeech(cue + body, false)).toEqual({ kind: 'confirm', body })
  })
  it.each([
    'Long MES',
    'Log this trade long MNQ or short MNQ',
    'Q log I went long on MES, I mean ES.',
    'Q log long and short on NQ'
  ])('requires review before an ambiguous write: %s', (raw) => {
    expect(parseSpeech(raw, false).kind).toBe('confirm')
  })
  it.each(['M N Q', 'Short', 'Below the London low', 'My stop was -4.5 points', 'I felt rushed'])(
    'attaches answers only when expecting a follow-up: %s',
    (raw) => {
      expect(parseSpeech(raw, true).kind).toBe('followup')
      expect(parseSpeech(raw, false).kind).not.toBe('followup')
    }
  )
  it('does not guess symbols from ordinary words or convert dollar amounts to clocks', () => {
    const body = 'I made a mess in queue at nine thirty dollars'
    expect(parseSpeech(body, false)).toEqual({ kind: 'ask', body })
  })
  it.each([
    ['Hey Q, log a trade. Long M E S at nine thirty a.m. after a London sweep and F V G.', 'MES', 'long', 570, 'fvg'],
    ['I just took a long on em en cue at nine thirty-five after a sweep and I F V G.', 'MNQ', 'long', 575, 'ifvg'],
    ['Hey log this trade. Short E S at eight thirty one. I F V G after a sweep, -$75.50.', 'ES', 'short', 511, 'ifvg'],
    ['Q log I entered long N Q at two oh five p.m. on an M S S.', 'NQ', 'long', 845, 'mss'],
    ['I just went long micro Nasdaq at nine thirty after a London sweep', 'MNQ', 'long', 570, 'sweep']
  ])('passes normalized words through the real journal reader: %s', (raw, instrument, direction, entryMin, confluence) => {
    const { kind, body } = parseSpeech(raw, true)
    expect(kind).toBe('log')
    const now = Date.UTC(2026, 10, 18, 14, 37, 20)
    const data = thought(body, now, defaultJournalConfig('America/Chicago', now), null)
    expect(data).toMatchObject({
      instrument,
      direction,
      entryMin,
      rawText: body,
      contracts: null,
      entryPrice: null,
      legs: []
    })
    expect(data.confluences.map((item) => item.id)).toContain(confluence)
  })
})

describe('correcting a held voice note', () => {
  it('suggests separate changes without silently changing a market or a number', () => {
    const held = parseSpeech('Log of trade. Short M and Q at 10.05 after a sweep.', false)
    expect(held).toEqual({ kind: 'confirm', body: 'Short M and Q at 10.05 after a sweep.' })
    expect(speechCorrections(held.body)).toEqual([
      { label: 'Use MNQ', text: 'Short MNQ at 10.05 after a sweep.' },
      { label: 'Use 10:05', text: 'Short M and Q at 10:05 after a sweep.' }
    ])
    expect(speechCorrections('Long MES at 942')).toEqual([{ label: 'Use 9:42', text: 'Long MES at 9:42' }])
    expect(speechCorrections('Long MES at 942.25')).toEqual([])
    expect(speechCorrections('Long MES at 942 dollars')).toEqual([])
  })
  it('does not append a fresh side and ticker to an unrelated trade', () => {
    expect(parseSpeech('Short MNQ', true).kind).toBe('confirm')
  })
})
