/**
 * One thing that cannot be drawn (a bug, one odd entry) takes nothing else with it. Without this
 * an error while drawing empties the whole window, and hiding and showing it does not help. What
 * he wrote is stored first and the error goes into the error log; in place of the view there is
 * one line and "Open it again". That draws it anew; when that did not help, a second time loads the
 * whole page again, with nothing lost. A view that failed behind another tab is tried again as he
 * comes to it.
 */
import { Component, type ReactNode } from 'react'
import { api } from '../lib/api'
import { useEscape } from '../lib/escape'
import { reportProblem } from '../lib/problems'
import { flushAll } from '../state/actions'

interface Props {
  /** What it is, for the error log. */
  where: string
  children: ReactNode
  /** What stands there instead. Left out: the line with "Open it again". */
  instead?: ReactNode
  /** Another tab is in front of it. */
  hidden?: boolean
  /** The way out beside "Open it again"; Esc goes there too. */
  back?: () => void
  /** Asked before it is drawn again: false holds it (what he wrote could not be stored yet). */
  before?: () => Promise<boolean>
  /** It broke, and this closes it: a panel, a picture. Nothing of it is left then that could break, so the next one opens. */
  onBroken?: () => void
}

/** Drawn anew and broken again within this time: the page is loaded again instead. */
const AGAIN_MS = 60_000
/** Closed, and broken again within this time: closing did not help, so it stays away. */
const CLOSED_MS = 1000

export class ErrorBoundary extends Component<Props, { broken: boolean }> {
  override state = { broken: false }
  private openedAgain = -Infinity

  static getDerivedStateFromError(): { broken: boolean } {
    return { broken: true }
  }

  override componentDidCatch(error: unknown): void {
    void flushAll()
    reportProblem(this.props.where, error)
    if (!this.props.onBroken) return
    this.props.onBroken()
    if (Date.now() - this.openedAgain < CLOSED_MS) return
    this.openedAgain = Date.now()
    this.setState({ broken: false })
  }

  override componentDidUpdate(previous: Props): void {
    if (this.state.broken && previous.hidden === true && this.props.hidden === false) this.setState({ broken: false })
  }

  private readonly again = async (): Promise<void> => {
    if (this.props.before && !(await this.props.before())) return
    if (Date.now() - this.openedAgain < AGAIN_MS) {
      await flushAll()
      void api.windowAction('reload')
      return
    }
    this.openedAgain = Date.now()
    this.setState({ broken: false })
  }

  override render(): ReactNode {
    if (!this.state.broken) return this.props.children
    const { instead, hidden = false, back } = this.props
    return instead !== undefined ? instead : <Broken hidden={hidden} back={back} again={() => void this.again()} />
  }
}

function Broken({ hidden, back, again }: { hidden: boolean; back?: () => void; again: () => void }) {
  useEscape(!hidden && back !== undefined, () => back?.())
  return (
    <section className="load-error" role="alert" hidden={hidden} data-testid="view-broken">
      <h1>This view hit a problem</h1>
      <button type="button" className="primary-button" onClick={again}>
        Open it again
      </button>
      {back ? (
        <button type="button" className="ghost-button" onClick={back}>
          Back
        </button>
      ) : null}
    </section>
  )
}
