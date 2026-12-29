/**
 * The one drawing of trades over a chart (IMPORT.md 5.2): his picture of it, or the day's candles
 * as the app kept them (Candles.tsx), and over it one SVG in the picture's own coordinates, so it
 * stays sharp at any zoom. Each trade is drawn the way TradingView's long / short position tool
 * draws one, so he knows it at once:
 *
 *   the target zone in the gain wash and the stop zone in the loss wash, from the entry line to
 *   the target and the stop (a trade with neither: the zone it made, entry to exit, in its result's
 *   colour); the part of the move he held a shade stronger; the entry line; a triangle at the entry
 *   candle pointing the trade's way; a dashed path to a ring at the exit; tags beside the box.
 *
 * Strokes keep their width at any zoom (non-scaling); marks and tags are sized in screen pixels
 * at the drawing's laid-out size. A hairline halo in the sheet's colour keeps every line and tag
 * legible on light and dark charts. The picture file is never changed.
 *
 *   'day'     every trade the picture holds, numbered as on the day's cards; tags only for the one
 *             pointed at or in focus. A box is a link to its trade's page.
 *   'trade'   one trade with every tag
 *   'before'  one trade cut at its entry candle: the entry marker and its "In" tag, nothing else.
 *             Nothing of the result is in the DOM: no exit, no money, no R, no right edge.
 */
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  barWidthOf,
  xOf,
  type TradeBox,
  type TradeMark,
} from "@shared/trades/chart";
import { attachmentUrl } from "@shared/types";
import { Candles, type CandleShot } from "./Candles";
import { placeTags, type PlacedTag, type Rect, type TagSpec } from "./layout";
import type { MarkTexts } from "./marks";
import type { ChartShot } from "./scene";

export type DrawingView = "day" | "trade" | "before";

export interface DrawnTrade {
  mark: TradeMark;
  box: TradeBox;
  texts: MarkTexts;
}

export interface DrawingProps {
  shot: ChartShot | CandleShot;
  /** The picture's own size in pixels. */
  size: { width: number; height: number };
  /** The part of the picture shown (the SVG's viewBox). */
  crop: Rect;
  view: DrawingView;
  trades: readonly DrawnTrade[];
  /** 'day': the trade lifted and named (pointed at, in focus, or its card pointed at). */
  active?: string | null;
  onActive?: (id: string | null) => void;
  /** 'day': a box opens its trade. */
  onOpen?: (id: string) => void;
  /** Candles without their scales (a thumbnail, a tile). */
  bare?: boolean;
  label: string;
  className?: string;
  testId?: string;
  children?: ReactNode;
}

/** Screen pixels: the type and the marks are this size at the drawing's laid-out size. */
const FONT = 11;
const TAG_H = 19;
const TAG_PAD = 6;
const GAP = 6;
/** Below this laid-out width the drawing is a thumbnail: boxes and marks, no tags. */
const COMPACT_BELOW = 300;

let measurer: CanvasRenderingContext2D | null = null;
/** A tag's text width in screen pixels at FONT. */
function textWidth(text: string): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * FONT * 0.6;
  measurer.font = `600 ${FONT}px 'Atkinson Hyperlegible Next Variable', 'Segoe UI', system-ui, sans-serif`;
  // Tabular figures are a touch wider than the proportional ones measured here.
  return measurer.measureText(text).width * 1.05;
}

const round = (value: number | null): string | undefined =>
  value === null ? undefined : value.toFixed(3);

type TagTone = "ink" | "gain" | "loss" | "flat";

interface Tag extends TagSpec {
  text: string;
  tone: TagTone;
  /** The line it names, in picture y. */
  lineY: number;
}

export function Drawing({
  shot,
  size,
  crop,
  view,
  trades,
  active = null,
  onActive,
  onOpen,
  bare = false,
  label,
  className,
  testId,
  children,
}: DrawingProps) {
  const svg = useRef<SVGSVGElement>(null);
  const clip = `tc-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [laid, setLaid] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // The laid-out size (not the zoomed one): marks and tags are sized from it.
  useLayoutEffect(() => {
    const element = svg.current;
    if (!element) return;
    const measure = (width: number, height: number): void =>
      setLaid((was) =>
        Math.abs(was.width - width) < 0.5 && Math.abs(was.height - height) < 0.5
          ? was
          : { width, height },
      );
    measure(element.clientWidth, element.clientHeight);
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) measure(box.width, box.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Picture pixels per screen pixel ('meet': the larger of the two).
  const u =
    laid.width > 0 && laid.height > 0
      ? Math.max(crop.width / laid.width, crop.height / laid.height)
      : crop.width / 640;
  const compact = laid.width > 0 && laid.width < COMPACT_BELOW;
  const fit = shot.chart;
  const plot = fit.plot;
  const area: Rect = {
    x: Math.max(crop.x, plot.x0),
    y: Math.max(crop.y, plot.y0),
    width: Math.max(
      0,
      Math.min(crop.x + crop.width, plot.x1) - Math.max(crop.x, plot.x0),
    ),
    height: Math.max(
      0,
      Math.min(crop.y + crop.height, plot.y1) - Math.max(crop.y, plot.y0),
    ),
  };
  const bar = barWidthOf(fit);

  // The one pointed at is drawn again on top, as a copy that takes no pointer: moving the
  // original in the DOM under a press would lose the click.
  const liftedCopy =
    view === "day" && active !== null
      ? (trades.find((t) => t.mark.id === active) ?? null)
      : null;

  const tagsFor = (
    trade: DrawnTrade,
    x0: number,
    x1: number,
  ): Array<Tag & PlacedTag> => {
    const { box, texts } = trade;
    const specs: Tag[] = [];
    const add = (
      key: string,
      text: string | null,
      y: number | null,
      tone: TagTone,
      prefer: "left" | "right",
    ): void => {
      if (text === null || y === null) return;
      const width = (textWidth(text) + TAG_PAD * 2) * u;
      specs.push({
        key,
        text,
        tone,
        y,
        lineY: y,
        x0,
        x1,
        prefer,
        width,
        height: TAG_H * u,
      });
    };
    add(
      "in",
      view === "day" && texts.number !== null
        ? `${texts.number} · ${texts.side} · ${texts.inText}`
        : `${texts.side} · ${texts.inText}`,
      box.yEntry,
      "ink",
      "left",
    );
    if (view !== "before") {
      add("target", texts.targetText, box.yTarget, "gain", "right");
      add("stop", texts.stopText, box.yStop, "loss", "right");
      add("out", texts.outText, box.yExit, texts.tone ?? "ink", "right");
    }
    const inset = 4 * u;
    // Over candles the tags keep off the prices and the times beside them.
    const within = "candles" in shot ? area : crop;
    const bounds = {
      x: within.x + inset,
      y: within.y + inset,
      width: within.width - 2 * inset,
      height: within.height - 2 * inset,
    };
    const placed = placeTags(specs, bounds, GAP * u);
    return specs.map((spec, index) => ({ ...spec, ...placed[index]! }));
  };

  const drawTrade = (trade: DrawnTrade, copy = false): ReactNode => {
    const { mark, box, texts } = trade;
    const id = mark.id;
    const xIn = xOf(fit, mark.tIn);
    const before = view === "before";
    // In and Out on one candle: as wide as a candle (or a few pixels), around it.
    const minWidth = Math.max(bar ?? 0, 6 * u);
    const wide = box.x1 - box.x0 >= minWidth;
    const x0 = wide ? box.x0 : (box.x0 + box.x1) / 2 - minWidth / 2;
    const x1 = wide ? box.x1 : x0 + minWidth;
    const xOut =
      mark.tOut === null
        ? null
        : Math.abs(xIn - box.x0) <= Math.abs(xIn - box.x1)
          ? box.x1
          : box.x0;
    const tone = texts.tone ?? "flat";
    const lifted = view !== "day" || active === id;
    const dimmed = view === "day" && active !== null && active !== id;
    const span = (a: number, b: number): { y: number; height: number } => ({
      y: Math.min(a, b),
      height: Math.max(Math.abs(b - a), 0.5 * u),
    });
    const zones: ReactNode[] = [];
    if (!before) {
      if (box.yTarget !== null)
        zones.push(
          <rect
            key="target"
            className="tc-zone is-gain"
            x={x0}
            width={x1 - x0}
            {...span(box.yEntry, box.yTarget)}
          />,
        );
      if (box.yStop !== null)
        zones.push(
          <rect
            key="stop"
            className="tc-zone is-loss"
            x={x0}
            width={x1 - x0}
            {...span(box.yEntry, box.yStop)}
          />,
        );
      if (box.yExit !== null) {
        // With a stop or a target the move he held is a shade stronger; with neither it is the zone itself.
        const alone = box.yTarget === null && box.yStop === null;
        zones.push(
          <rect
            key="held"
            className={`tc-zone ${alone ? "is-made" : "is-held"} is-${tone}`}
            x={x0}
            width={(xOut ?? x1) - x0 || x1 - x0}
            {...span(box.yEntry, box.yExit)}
          />,
        );
      }
      if (box.yTarget !== null)
        zones.push(
          <line
            key="target-edge"
            className="tc-edge is-gain"
            x1={x0}
            x2={x1}
            y1={box.yTarget}
            y2={box.yTarget}
          />,
        );
      if (box.yStop !== null)
        zones.push(
          <line
            key="stop-edge"
            className="tc-edge is-loss"
            x1={x0}
            x2={x1}
            y1={box.yStop}
            y2={box.yStop}
          />,
        );
    }
    const s = (n: number): number => n * u;
    const up = mark.direction !== "short";
    // The triangle sits beside the entry line, its tip on it, pointing the trade's way.
    const tip =
      mark.direction === null
        ? null
        : up
          ? box.yEntry + s(2)
          : box.yEntry - s(2);
    const baseY = tip === null ? 0 : up ? tip + s(8) : tip - s(8);
    const triangle =
      tip === null
        ? `M ${xIn} ${box.yEntry - s(5)} L ${xIn + s(5)} ${box.yEntry} L ${xIn} ${box.yEntry + s(5)} L ${xIn - s(5)} ${box.yEntry} Z`
        : `M ${xIn} ${tip} L ${xIn + s(5)} ${baseY} L ${xIn - s(5)} ${baseY} Z`;
    const entryLine = before ? null : (
      <g className="tc-entry">
        <line
          className="tc-line"
          x1={x0}
          x2={x1}
          y1={box.yEntry}
          y2={box.yEntry}
        />
      </g>
    );
    const exit =
      before || xOut === null || box.yExit === null ? null : (
        <g className={`tc-exit is-${tone}`}>
          <line
            className="tc-path"
            x1={xIn}
            y1={box.yEntry}
            x2={xOut}
            y2={box.yExit}
          />
          <circle className="tc-ring" cx={xOut} cy={box.yExit} r={s(3.5)} />
        </g>
      );
    const badge =
      view === "day" && texts.number !== null ? (
        <g
          className="tc-badge"
          transform={`translate(${xIn - s(up ? 10 : 10)} ${up ? box.yEntry - s(10) : box.yEntry + s(10)})`}
        >
          <circle r={s(8)} />
          <text dy="0.34em" style={{ fontSize: s(10) }}>
            {texts.number}
          </text>
        </g>
      ) : null;
    const name = before ? texts.nameBefore : texts.name;
    const interactive = view === "day" && onOpen !== undefined && !copy;
    const data = copy
      ? {}
      : {
          "data-testid": "chart-trade",
          "data-entry-id": id,
          "data-number": texts.number ?? undefined,
          "data-x-in": round(xIn),
          "data-y-entry": round(box.yEntry),
          ...(before
            ? {}
            : {
                "data-x0": round(box.x0),
                "data-x1": round(box.x1),
                "data-y-exit": round(box.yExit),
                "data-y-stop": round(box.yStop),
                "data-y-target": round(box.yTarget),
              }),
        };
    return (
      <g
        key={copy ? `lift-${id}` : id}
        className={`tc-trade${copy ? " is-copy" : ""} is-${mark.direction ?? "none"}${lifted ? " is-lifted" : ""}${dimmed ? " is-dimmed" : ""}${interactive ? " is-link" : ""}`}
        {...data}
        {...(interactive
          ? {
              tabIndex: 0,
              role: "link",
              "aria-label": `${name}. Open the trade`,
              onClick: () => onOpen(id),
              onKeyDown: (event: ReactKeyboardEvent<SVGGElement>) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(id);
                }
              },
              onPointerEnter: () => onActive?.(id),
              onPointerLeave: () => onActive?.(null),
              onFocus: () => onActive?.(id),
              onBlur: () => onActive?.(null),
            }
          : {})}
      >
        {interactive ? <title>{name}</title> : null}
        <g clipPath={`url(#${clip})`}>
          {interactive ? (
            <rect
              className="tc-hit"
              x={x0 - s(4)}
              width={x1 - x0 + s(8)}
              {...span(
                Math.min(
                  box.yEntry,
                  box.yStop ?? box.yEntry,
                  box.yTarget ?? box.yEntry,
                  box.yExit ?? box.yEntry,
                ) - s(4),
                Math.max(
                  box.yEntry,
                  box.yStop ?? box.yEntry,
                  box.yTarget ?? box.yEntry,
                  box.yExit ?? box.yEntry,
                ) + s(4),
              )}
            />
          ) : null}
          {zones}
          {entryLine}
          {exit}
          <path className="tc-marker tc-halo-fill" d={triangle} />
          {badge}
        </g>
      </g>
    );
  };

  const lifted =
    view === "day"
      ? (trades.find((t) => t.mark.id === active) ?? null)
      : (trades[0] ?? null);
  const tags =
    !compact && lifted
      ? tagsFor(
          lifted,
          Math.max(lifted.box.x0, crop.x),
          Math.min(lifted.box.x1, crop.x + crop.width),
        )
      : [];

  return (
    <svg
      ref={svg}
      className={`tc tc-${view}${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`}
      viewBox={`${crop.x} ${crop.y} ${crop.width} ${crop.height}`}
      preserveAspectRatio="xMidYMid meet"
      role={view === "day" ? "group" : "img"}
      aria-label={label}
      data-testid={testId}
      data-view={view}
      data-shot={shot.id}
      data-crop={`${crop.x.toFixed(3)} ${crop.y.toFixed(3)} ${crop.width.toFixed(3)} ${crop.height.toFixed(3)}`}
      style={{ "--tc-ratio": crop.width / crop.height } as CSSProperties}
    >
      <defs>
        <clipPath id={clip}>
          <rect x={area.x} y={area.y} width={area.width} height={area.height} />
        </clipPath>
        <clipPath id={`${clip}-crop`}>
          <rect x={crop.x} y={crop.y} width={crop.width} height={crop.height} />
        </clipPath>
      </defs>
      {/* Nothing outside the crop shows, not even where the drawing's box is wider than the crop's shape. */}
      <g clipPath={`url(#${clip}-crop)`}>
        {"candles" in shot ? (
          <Candles shot={shot} u={u} bare={bare || compact} />
        ) : (
          <image
            className="tc-picture"
            href={attachmentUrl(shot.attachmentId, "full")}
            x={0}
            y={0}
            width={size.width}
            height={size.height}
            preserveAspectRatio="none"
          />
        )}
        <g className="tc-trades">{trades.map((trade) => drawTrade(trade))}</g>
        {liftedCopy ? (
          <g className="tc-lift" aria-hidden="true">
            {drawTrade(liftedCopy, true)}
          </g>
        ) : null}
        {tags.length > 0 ? (
          <g className="tc-tags" aria-hidden="true" data-testid="chart-tags">
            {tags.map((tag) => (
              <g
                key={tag.key}
                className={`tc-tag is-${tag.tone}`}
                data-tag={tag.key}
                transform={`translate(${tag.x} ${tag.y})`}
              >
                <rect
                  className="tc-tag-halo"
                  x={-u}
                  y={-u}
                  width={tag.width + 2 * u}
                  height={tag.height + 2 * u}
                  rx={4 * u}
                />
                <rect
                  className="tc-tag-back"
                  width={tag.width}
                  height={tag.height}
                  rx={3 * u}
                />
                <text
                  x={TAG_PAD * u}
                  y={tag.height / 2}
                  dy="0.35em"
                  style={{ fontSize: FONT * u }}
                >
                  {tag.text}
                </text>
              </g>
            ))}
          </g>
        ) : null}
      </g>
      {children}
    </svg>
  );
}
