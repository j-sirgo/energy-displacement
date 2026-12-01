import { useState } from "react";
import * as d3 from "d3";
import { FOCUS } from "./derive";
import type { CountryPoint, CountrySeries } from "./derive";
import { COLOR_FOSSIL_FELL, COLOR_FOSSIL_ROSE, COLOR_HIGHLIGHT, COLOR_TEXT } from "./colors";

type SmallMultiplesProps = {
  width: number;
  data: CountrySeries[];
};

// the grid is computed from the width: about one column per 220px, or per 150px on a
// phone-sized chart, so a phone gets two columns instead of one very long one
const PANEL_MIN_WIDTH = 220;
const PANEL_MIN_WIDTH_NARROW = 150;
const NARROW_CHART = 520;
const COMPACT_PANEL = 190; // below this panel width, the scale label is shortened
export const PANEL_HEIGHT = 130;
const PANEL_MARGIN = { top: 22, right: 8, bottom: 18, left: 8 };
const GAP = 12; // horizontal space between panels

export const getColumnCount = (width: number) =>
  Math.max(1, Math.floor(width / (width < NARROW_CHART ? PANEL_MIN_WIDTH_NARROW : PANEL_MIN_WIDTH)));

const formatMax = d3.format(","); // 40000 -> "40,000"
const formatMaxCompact = d3.format(".2~s"); // 40000 -> "40k"
const formatYear = d3.format("d");
const formatValue = d3.format(",.0f");

// white outline behind the hovered values, so the lines can't cut through them
const halo = { stroke: "white", strokeWidth: 3, paintOrder: "stroke" } as const;

type PanelProps = {
  series: CountrySeries;
  width: number;
  xDomain: [number, number];
  // the year under the cursor in any panel, marked in every panel; null when not hovering
  hoveredYear: number | null;
  // true only in the panel the cursor is in: that one also prints its two values
  showValues: boolean;
  // called with the year under the cursor when the mouse moves over this panel
  onHover: (year: number) => void;
};

const Panel = ({ series, width, xDomain, hoveredYear, showValues, onHover }: PanelProps) => {
  const boundsWidth = width - PANEL_MARGIN.left - PANEL_MARGIN.right;
  const boundsHeight = PANEL_HEIGHT - PANEL_MARGIN.top - PANEL_MARGIN.bottom;

  // shared x across panels; free y per panel, so each country's own mix is readable
  const xScale = d3.scaleLinear().domain(xDomain).range([0, boundsWidth]);
  const yMax = d3.max(series.points, (p) => Math.max(p.fossil ?? 0, p.lowCarbon ?? 0)) ?? 0;
  const yScale = d3.scaleLinear().domain([0, yMax]).nice(2).range([boundsHeight, 0]);
  const yTop = yScale.domain()[1];

  // .defined() breaks the line at null values instead of drawing them as zero
  const lineFor = (key: "fossil" | "lowCarbon") =>
    d3
      .line<CountryPoint>()
      .defined((p) => p[key] !== null)
      .x((p) => xScale(p.year))
      .y((p) => yScale(p[key] ?? 0))(series.points) ?? undefined;

  // arrow after the name: down if fossil fell over the focus decade, up if it rose.
  // A shape, not a color, so green and orange only ever mean the two lines.
  const fossilAt = (year: number) => series.points.find((p) => p.year === year)?.fossil ?? null;
  const fossilStart = fossilAt(FOCUS[0]);
  const fossilEnd = fossilAt(FOCUS[1]);
  const fossilArrow =
    fossilStart === null || fossilEnd === null ? null : fossilEnd < fossilStart ? "▼" : "▲";

  // --- hover ---
  // this country's point for the hovered year; missing for Russia before 1985
  const hoveredX = hoveredYear === null ? null : xScale(hoveredYear);
  const hoveredPoint =
    hoveredYear === null ? null : (series.points.find((p) => p.year === hoveredYear) ?? null);
  // one mark per line that has a value that year, highest on screen first
  const marks = [
    { key: "fossil", value: hoveredPoint?.fossil ?? null, color: COLOR_FOSSIL_ROSE },
    { key: "lowCarbon", value: hoveredPoint?.lowCarbon ?? null, color: COLOR_FOSSIL_FELL },
  ]
    .flatMap((m) => (m.value === null ? [] : [{ ...m, value: m.value, y: yScale(m.value) }]))
    .sort((a, b) => a.y - b.y);
  // value labels: the upper line's goes above its dot and the lower line's below, then both
  // are kept inside the panel and at least 12px apart, for years when the lines are close
  const labelYs = marks.map((m, i) => (i === 0 ? m.y - 5 : m.y + 12));
  if (labelYs.length === 2) {
    labelYs[1] = Math.min(labelYs[1], boundsHeight - 3);
    labelYs[0] = Math.max(9, Math.min(labelYs[0], labelYs[1] - 12));
    labelYs[1] = Math.max(labelYs[1], labelYs[0] + 12);
  } else if (labelYs.length === 1) {
    labelYs[0] = Math.max(9, labelYs[0]);
  }
  // the values go on the side of the cursor line with more room
  const valuesRight = hoveredX !== null && hoveredX < boundsWidth / 2;

  return (
    <g transform={`translate(${PANEL_MARGIN.left},${PANEL_MARGIN.top})`}>
      {/* shaded focus decade, drawn first so the lines sit on top */}
      <rect
        x={xScale(FOCUS[0])}
        width={xScale(FOCUS[1]) - xScale(FOCUS[0])}
        y={0}
        height={boundsHeight}
        fill={COLOR_HIGHLIGHT}
      />
      {/* a <tspan> continues on the same line right after the preceding text, so the
          arrow sits after the name without us having to measure the name's width */}
      <text y={-8} fontSize={12} fontWeight={600} fill={COLOR_TEXT}>
        {series.country}
        {fossilArrow && (
          <tspan dx={4} fontSize={9} fontWeight={400} fill="#57606a">
            {fossilArrow}
          </tspan>
        )}
      </text>

      {/* top gridline labeled with this panel's own maximum */}
      <line x1={0} x2={boundsWidth} y1={0} y2={0} stroke="#eaeef2" />
      <text x={boundsWidth} y={-8} textAnchor="end" fontSize={10} fill="#57606a">
        {width < COMPACT_PANEL ? formatMaxCompact(yTop) : `${formatMax(yTop)} TWh`}
      </text>
      <line x1={0} x2={boundsWidth} y1={boundsHeight} y2={boundsHeight} stroke="#8c959f" />

      <path d={lineFor("fossil")} fill="none" stroke={COLOR_FOSSIL_ROSE} strokeWidth={1.75} />
      <path d={lineFor("lowCarbon")} fill="none" stroke={COLOR_FOSSIL_FELL} strokeWidth={1.75} />

      {/* first and last year only; the x range is the same in every panel. While hovering,
          the hovered year takes their place so the two can't overlap */}
      {hoveredX === null ? (
        <>
          <text y={boundsHeight + 13} fontSize={10} fill="#57606a">
            {formatYear(xDomain[0])}
          </text>
          <text x={boundsWidth} y={boundsHeight + 13} textAnchor="end" fontSize={10} fill="#57606a">
            {formatYear(xDomain[1])}
          </text>
        </>
      ) : (
        <g>
          {/* cursor line at the hovered year, in every panel */}
          <line x1={hoveredX} x2={hoveredX} y1={0} y2={boundsHeight} stroke="#8c959f" />
          <text
            // kept 12px inside the panel so a year at either end isn't cut off
            x={Math.max(12, Math.min(boundsWidth - 12, hoveredX))}
            y={boundsHeight + 13}
            textAnchor="middle"
            fontSize={10}
            fontWeight={showValues ? 600 : 400}
            fill={showValues ? COLOR_TEXT : "#57606a"}
          >
            {hoveredYear}
          </text>
          {marks.map((m) => (
            <circle key={m.key} cx={hoveredX} cy={m.y} r={3} fill={m.color} stroke="white" />
          ))}
          {/* the two values, only in the panel under the cursor */}
          {showValues &&
            marks.map((m, i) => (
              <text
                key={m.key}
                x={hoveredX + (valuesRight ? 6 : -6)}
                y={labelYs[i]}
                textAnchor={valuesRight ? "start" : "end"}
                fontSize={10}
                fontWeight={600}
                fill={m.color}
                {...halo}
              >
                {formatValue(m.value)}
              </text>
            ))}
        </g>
      )}

      {/* invisible rect over the whole panel cell, drawn last so it receives the mouse.
          It reaches half the gap past each side, so neighboring panels' rects touch and the
          cursor is always over one of them */}
      <rect
        x={-PANEL_MARGIN.left - GAP / 2}
        y={-PANEL_MARGIN.top}
        width={width + GAP}
        height={PANEL_HEIGHT}
        fill="transparent"
        onMouseMove={(e) => {
          // cursor x inside the plot area: window position, minus the rect's left edge,
          // minus the part of the rect that sits left of the plot area
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left - GAP / 2 - PANEL_MARGIN.left;
          // xScale.invert turns pixels back into a year; round to snap to a whole year
          const year = Math.round(xScale.invert(x));
          onHover(Math.max(xDomain[0], Math.min(xDomain[1], year)));
        }}
      />
    </g>
  );
};

export const SmallMultiples = ({ width, data }: SmallMultiplesProps) => {
  // the hover state lives here, above the panels, because every panel has to read the same
  // year: lifting state up, on a small scale. Both values are primitives (a number and a
  // string), so setting one to the value it already has does not re-render; the 27 panels
  // redraw only when the cursor reaches a new year or a new panel
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [hoveredCountry, setHoveredCountry] = useState<string | null>(null);

  if (width <= 0 || data.length === 0) return null;

  const columns = getColumnCount(width);
  const rows = Math.ceil(data.length / columns);
  const panelWidth = (width - GAP * (columns - 1)) / columns;
  const height = rows * PANEL_HEIGHT;

  const xDomain = d3.extent(data.flatMap((s) => s.points), (p) => p.year) as [number, number];

  return (
    // the hover is cleared only when the cursor leaves the whole svg, not each panel, so
    // moving from one panel to the next never passes through a "nothing hovered" state
    <svg
      width={width}
      height={height}
      onMouseLeave={() => {
        setHoveredYear(null);
        setHoveredCountry(null);
      }}
    >
      {data.map((series, i) => {
        // fill the grid row by row
        const col = i % columns;
        const row = Math.floor(i / columns);
        return (
          <g key={series.country} transform={`translate(${col * (panelWidth + GAP)},${row * PANEL_HEIGHT})`}>
            <Panel
              series={series}
              width={panelWidth}
              xDomain={xDomain}
              hoveredYear={hoveredYear}
              showValues={hoveredCountry === series.country}
              onHover={(year) => {
                setHoveredYear(year);
                setHoveredCountry(series.country);
              }}
            />
          </g>
        );
      })}
    </svg>
  );
};
