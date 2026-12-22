/**
 * The numbers of one trade, beside its chart (DAY.md 5.4): the money, large and coloured, with
 * the W / L mark; points and R; side, size and market; In and Out with their times and how long
 * it was held; stop and target; the session and killzone its time falls in; the accounts line,
 * opening to each account (legs/LegsEditor).
 *
 * Every figure is changed in place: a click opens the same editor the fact sheet uses
 * (facts/FactEditor), so each change is `setByHand` and one undo step. Nothing asks to be
 * filled: a number the trade does not have is a quiet dash that can be clicked. A value that is
 * not his own (his usual stop, the time it was logged) is dim; the size and the accounts carried
 * over onto a trade he only said are not drawn at all. With the lens on R, the R leads and no
 * dollar figure is drawn.
 *
 * A run (several trades logged as one) shows its window and counts in place of In and Out.
 * The plan (his rules) is drawn only when he tracks rules (useShowRules).
 */
import { ChevronRight } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { InstrumentKey } from '@shared/risk'
import { asSaid, entryNet, inNoFigure, isSaidOnly, outcomeOf, pointsOf, realizedR } from '@shared/trades/math'
import type { Entry, EntryData } from '@shared/trades/types'
import { quoteOf } from '../box/reading'
import { changeByHand, FactEditor } from '../facts/FactEditor'
import { Phrases, PlanList } from '../facts/FactSheet'
import { accountsLine, legDots, netArithmetic, planLine, type FieldId } from '../facts/model'
import { pts, r as rText, rGiven, toneOf, toneOfR } from '../format'
import { LegsEditor } from '../legs/LegsEditor'
import { saidHead, saidWait } from '../said/model'
import { useAllEntries, useConfig, useQueryContext, useShowRules, useUnit } from '../select'
import { AccountDots } from '../ui/AccountDots'
import { Mark } from '../ui/Mark'
import { Money } from '../ui/Money'
import { ResultMark } from '../ui/ResultMark'
import { Side } from '../ui/Side'
import { entryTitle } from './model'
import { contractHint, hasNumbers, numberRows, placeLine, placeOf, placeParts, sizeQuestion, type Cell } from './tradeview'

interface OpenEditor {
  field: FieldId
  anchor: HTMLElement
}

export function Numbers({ entry }: { entry: Entry }) {
  const config = useConfig()
  const unit = useUnit()
  const ctx = useQueryContext()
  const entries = useAllEntries()
  const showRules = useShowRules()
  const [editor, setEditor] = useState<OpenEditor | null>(null)
  const [legsOpen, setLegsOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [rowsAsked, setRowsAsked] = useState(false)
  const legsToggle = useRef<HTMLButtonElement>(null)

  const data = entry.data
  const run = data.kind === 'run'
  const net = entryNet(data, { config })
  const aside = inNoFigure(data)
  const saidOnly = isSaidOnly(data)
  const told = asSaid(data)
  const outcome = aside ? null : outcomeOf(data, { config })
  const rValue = aside || run ? null : realizedR(data, { config })
  // His own R as he gave it; one worked out as every other R is written.
  const worked = rValue !== data.r
  const rWritten = rValue === null ? '' : worked ? rText(rValue) : rGiven(rValue)
  const points = aside || run ? null : pointsOf(data)
  const inMoney = unit === 'money'
  const showRows = hasNumbers(data) || rowsAsked
  const accounts = accountsLine(told, config, unit)
  const place = placeOf(data, config)
  const [first, ...within] = placeParts(place)
  const question = sizeQuestion(data)
  const noResult = !aside && !net.known && rValue === null && outcome === null
  const notes = [net.beforeFees ? 'before fees' : '', net.partial ? 'so far' : ''].filter(Boolean).join(', ')

  const open = (field: FieldId, anchor: HTMLElement): void => setEditor({ field, anchor })
  const expanded = (field: FieldId): boolean | undefined => (editor?.field === field ? true : undefined)

  /** One value as a button that opens its editor. */
  const value = (cell: Cell, children?: ReactNode): ReactNode => {
    const empty = cell.text === ''
    const quote = cell.key ? quoteOf(data.rawText, data.reader.spans[cell.key]) : ''
    return (
      <button
        key={cell.field}
        type="button"
        className={`trade-value${empty ? ' is-empty' : ''}${cell.dim ? ' is-dim' : ''}`}
        aria-label={empty ? `${cell.name}: not set` : `${cell.name}: ${cell.text}`}
        aria-haspopup="dialog"
        aria-expanded={expanded(cell.field)}
        title={quote ? `From your words: “${quote}”` : cell.dim ? `${cell.name}: not from your words` : `Change ${cell.name.toLowerCase()}`}
        data-testid={`trade-${cell.field}`}
        data-dim={cell.dim || undefined}
        onClick={(event) => open(cell.field, event.currentTarget)}
      >
        {children ?? (empty ? '—' : cell.text)}
      </button>
    )
  }
  const plain = (field: FieldId, name: string, text: string | null, children?: ReactNode): ReactNode =>
    value({ field, name, text: text ?? '', dim: text !== null && data.origins[field as keyof EntryData['origins']]?.from === 'default', key: null }, children)

  return (
    <section className="trade-numbers" aria-label="Numbers" data-testid="trade-numbers">
      <h1 className="trade-kicker" data-testid="entry-title">
        {entryTitle(entry, ctx)}
      </h1>

      <div className="trade-result" data-testid="entry-figures" data-tone={net.known ? toneOf(net.cents) : undefined}>
        {data.missed ? (
          <ResultMark outcome={null} missed size="lg" testId="entry-mark" />
        ) : saidOnly ? (
          // His words are not a fill: no figure until the copier's file confirms the trade, or he links it (said/model.ts `saidWait`).
          <span className="entry-no-result entry-said-only" data-testid="entry-said-only">
            <Mark mark="none" />
            {saidHead(saidWait(data, entries, config.profile.timeZone))}
          </span>
        ) : (
          <>
            {inMoney && net.known ? (
              <button type="button" className="trade-money" aria-expanded={legsOpen} aria-label="The money, account by account" title="Account by account" onClick={() => setLegsOpen((on) => !on)}>
                <Money cents={net.cents} size="xl" testId="entry-net" />
              </button>
            ) : !inMoney && rValue !== null ? (
              <span className={`money is-xl is-${toneOfR(rValue)}`} data-tone={toneOfR(rValue)}>
                <span className="money-figure" data-testid="entry-r">
                  {rWritten}
                </span>
              </span>
            ) : null}
            {outcome ? (
              <button type="button" className="trade-mark" aria-haspopup="menu" aria-expanded={expanded('outcome')} title="Change the outcome" data-testid="trade-outcome" onClick={(event) => open('outcome', event.currentTarget)}>
                <ResultMark outcome={outcome} size="lg" testId="entry-mark" />
              </button>
            ) : null}
            {noResult ? (
              hasNumbers(data) && !run ? (
                // Said in words: the mark alone is too small to tell "no result" from a figure.
                <span className="entry-no-result" data-testid="entry-no-result">
                  <Mark mark="none" />
                  no result yet
                </span>
              ) : null
            ) : null}
          </>
        )}
        {inMoney && notes ? <span className="trade-result-note">{notes}</span> : null}
      </div>

      {points !== null || (inMoney && rValue !== null) ? (
        <p className="trade-sub">
          {points !== null ? (
            data.entryPrice === null || data.exitPrice === null ? (
              plain('resultPoints', 'Points', pts(points))
            ) : (
              <span className="num" data-testid="entry-points">
                {pts(points)}
              </span>
            )
          ) : null}
          {inMoney && rValue !== null ? (
            <button type="button" className={`trade-value${worked ? ' is-worked' : ''}`} aria-label={`R: ${rWritten}`} aria-haspopup="dialog" aria-expanded={expanded('r')} title={worked ? 'Worked out from In, Stop and Out' : 'Change R'} data-testid="entry-r" onClick={(event) => open('r', event.currentTarget)}>
              {rWritten}
            </button>
          ) : null}
        </p>
      ) : null}

      {showRows ? (
        <>
          <div className="trade-what" data-testid="trade-what">
            {run ? null : plain('direction', 'Side', data.direction === null ? null : data.direction === 'long' ? 'Long' : 'Short', data.direction ? <Side direction={data.direction} /> : undefined)}
            {plain('contracts', run ? 'Contracts a trade' : 'Contracts', told.contracts === null ? null : String(told.contracts))}
            {/* Asked "Micro or mini?", he sees which one it is taken for. */}
            {plain('instrument', 'Market', question ? data.instrument : told.instrument)}
          </div>
          {question ? <SizeQuestion entryId={entry.id} choices={question} /> : null}

          <dl className="trade-rows">
            {numberRows(data, config.profile).map((row) => (
              <div key={row.id} className="trade-row" data-row={row.id}>
                <dt>{row.label}</dt>
                <dd>
                  {row.cells.map((cell) => value(cell))}
                  {row.note ? (
                    <span className="trade-row-note" data-testid={`trade-${row.id}-note`}>
                      {row.note}
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <button type="button" className="entry-quiet trade-add-numbers" data-testid="trade-add-numbers" onClick={() => setRowsAsked(true)}>
          Add its numbers
        </button>
      )}

      {first ? (
        <p className="trade-place" data-testid="fact-row-worked">
          {data.session !== null ? (
            <>
              {plain('session', 'Session', first)}
              {within.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </>
          ) : (
            placeLine(place)
          )}
        </p>
      ) : null}

      {accounts || legsOpen ? (
        <div className="trade-accounts" data-row="accounts">
          <button ref={legsToggle} type="button" className={`trade-accounts-line${legsOpen ? ' is-open' : ''}`} aria-expanded={legsOpen} aria-label={`Accounts${accounts ? `: ${accounts}` : ''}`} data-testid="fact-legs-toggle" onClick={() => setLegsOpen((on) => !on)}>
            <AccountDots dots={legDots(told, config)} />
            <span className="trade-accounts-text" data-testid="trade-accounts">
              {accounts ? <Phrases text={accounts} /> : 'Accounts'}
            </span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      ) : showRows ? (
        <button type="button" className="entry-quiet trade-add-accounts" data-testid="fact-legs-toggle" aria-expanded={false} onClick={() => setLegsOpen(true)}>
          Accounts
        </button>
      ) : null}
      {legsOpen ? (
        <div className="trade-detail" data-testid="fact-legs">
          <NetSum lines={netArithmetic(data, config)} />
          <LegsEditor
            entryId={entry.id}
            onClose={() => {
              setLegsOpen(false)
              legsToggle.current?.focus({ preventScroll: true })
            }}
          />
        </div>
      ) : null}

      {showRules && data.rules.length > 0 ? (
        <div className="trade-plan" data-row="plan">
          <button type="button" className={`trade-accounts-line${planOpen ? ' is-open' : ''}`} aria-expanded={planOpen} data-testid="fact-plan-toggle" onClick={() => setPlanOpen((on) => !on)}>
            <span className="trade-accounts-text" data-testid="trade-plan">
              Plan{planLine(data) ? ` · ${planLine(data)}` : ''}
            </span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
          {planOpen ? <PlanList entryId={entry.id} data={data} readOnly={false} /> : null}
        </div>
      ) : null}

      {editor ? (
        <FactEditor
          entryId={entry.id}
          field={editor.field}
          anchor={editor.anchor}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </section>
  )
}

/** The arithmetic behind the money: "16 pts × $5 × 2 × 3 accounts = +$480". */
function NetSum({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null
  return (
    <p className="trade-sum" data-testid="fact-sum" role="note">
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </p>
  )
}

/** The one question a trade made from his words may be asked: which contract it was. */
function SizeQuestion({ entryId, choices }: { entryId: string; choices: InstrumentKey[] }) {
  return (
    <p className="trade-question" data-testid="trade-size-question">
      <span>{choices.length === 2 ? 'Micro or mini?' : 'Which market?'}</span>
      {choices.map((key) => (
        <button
          key={key}
          type="button"
          className="link-button"
          title={contractHint(key)}
          data-testid={`trade-size-${key}`}
          onClick={(event) => {
            const numbers = event.currentTarget.closest('.trade-numbers')
            changeByHand(entryId, 'instrument', key, 'market')
            // The question goes with its answer: the keyboard moves to the market it set.
            requestAnimationFrame(() => numbers?.querySelector<HTMLElement>('[data-testid="trade-instrument"]')?.focus({ preventScroll: true }))
          }}
        >
          {key}
        </button>
      ))}
    </p>
  )
}
