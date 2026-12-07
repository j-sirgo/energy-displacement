import { useState } from "react";
import * as d3 from "d3";
import { FOSSIL, LOW_CARBON, SOURCE_LABELS, getChangeGroup } from "./derive";
import type { ChangeGroup, CountryChange } from "./derive";
import type { EnergySource } from "./data";
import { Tooltip, TOOLTIP_OFFSET } from "./Tooltip";
import type { InteractionData } from "./Tooltip";
import { COLOR_FOSSIL_FELL, COLOR_FOSSIL_ROSE, COLOR_TEXT } from "./colors";

type ReplacementScatterProps = {
  width: number;
  height: number;
  data: CountryChange[];
  // a group hovered in the card's subtitle (state lifted up to App), or null
  hoveredGroup: ChangeGroup | null;
};

const MARGIN = { top: 16, right: 28, bottom: 48, left: 64 };

// symlog: linear within about ±SYMLOG_CONSTANT TWh, logarithmic beyond,
// so China does not squash the other 26 countries into a corner
const SYMLOG_CONSTANT = 100;
const X_DOMAIN: [number, number] = [-300, 10000];
const Y_DOMAIN: [number, number] = [-1500, 15000];
const X_TICKS = [-100, 0, 100, 300, 1000, 3000, 10000];
const Y_TICKS = [-1000, -300, -100, 0, 100, 300, 1000, 3000, 10000];

const DOT_RADIUS = 5;
const LABEL_FONT_SIZE = 11;
const LABEL_CHAR_WIDTH = 6.2; // rough width of one character at LABEL_FONT_SIZE
const LABEL_HEIGHT = 12;

const formatTick = d3.format(",");

// opacity of the dots and labels that are not the hovered country or group
const DIMMED = 0.2;

// the tooltip's second line: the country's group, in the subtitle's words
const GROUP_TEXT: Record<ChangeGroup, string> = {
  added: "Fossil use grew",
  replaced: "Fossil use fell, low-carbon grew by more",
  usedLess: "Used less energy overall",
};

// white outline behind text, so gridlines and dots can't cut through it
const halo = { stroke: "white", strokeWidth: 3, paintOrder: "stroke" } as const;

type Box = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

type PlacedLabel = {
  country: string;
  x: number;
  y: number;
  anchor: "start" | "end" | "middle";
  // leader line from the dot's edge to the label, when the label sits away from its dot
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
};

// rings of distances (px) and directions tried around each dot, nearest first. The first
// ring is the four spots right next to the dot (no leader line); the rest try 12 directions
// at growing distances and get a leader line, like ggrepel in R
const NEAR_DIRECTIONS = [0, 180, 270, 90]; // right, left, above, below (SVG y points down)
const FAR_DIRECTIONS = d3.range(0, 360, 30);
const FAR_DISTANCES = [22, 34, 48, 64, 82];

// greedy label placement: biggest changes first, so the large countries get the best spots.
// A label that cannot fit anywhere within the outer ring is left out rather than overlapping.
const placeLabels = (
  points: { country: string; cx: number; cy: number; size: number }[],
  boundsWidth: number,
  boundsHeight: number,
  reserved: Box[], // areas no label may cover, such as the dashed line's own label
): PlacedLabel[] => {
  const dotBox = (q: { cx: number; cy: number }): Box => ({
    x0: q.cx - DOT_RADIUS - 1,
    y0: q.cy - DOT_RADIUS - 1,
    x1: q.cx + DOT_RADIUS + 1,
    y1: q.cy + DOT_RADIUS + 1,
  });
  const dotBoxes = points.map(dotBox);
  const taken: Box[] = [...reserved];
  const placed: PlacedLabel[] = [];

  // a label box at angle and distance from the dot; the anchor side follows the angle,
  // so a label to the right starts at the point and one to the left ends there
  const candidate = (cx: number, cy: number, w: number, angle: number, distance: number) => {
    const rad = (angle * Math.PI) / 180;
    const px = cx + distance * Math.cos(rad);
    const py = cy + distance * Math.sin(rad);
    const cos = Math.cos(rad);
    const anchor: PlacedLabel["anchor"] = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
    const x0 = anchor === "start" ? px : anchor === "end" ? px - w : px - w / 2;
    // labels straight above or below sit with their near edge at the point
    const sin = Math.sin(rad);
    const yMid = anchor === "middle" ? py + (sin < 0 ? -LABEL_HEIGHT / 2 : LABEL_HEIGHT / 2) : py;
    const box: Box = { x0, y0: yMid - LABEL_HEIGHT / 2, x1: x0 + w, y1: yMid + LABEL_HEIGHT / 2 };
    return { anchor, x: px, y: yMid, box };
  };

  const fits = (box: Box, own: number) =>
    box.x0 >= 0 &&
    box.x1 <= boundsWidth + MARGIN.right - 2 &&
    box.y0 >= 0 &&
    box.y1 <= boundsHeight &&
    !taken.some((other) => overlaps(box, other)) &&
    !dotBoxes.some((d, i) => i !== own && overlaps(box, d));

  const order = points.map((q, i) => ({ ...q, i })).sort((m, n) => n.size - m.size);
  for (const q of order) {
    const w = q.country.length * LABEL_CHAR_WIDTH;
    const gap = DOT_RADIUS + 3;

    let found: (ReturnType<typeof candidate> & { far: boolean }) | null = null;
    for (const angle of NEAR_DIRECTIONS) {
      const c = candidate(q.cx, q.cy, w, angle, gap);
      if (fits(c.box, q.i)) { found = { ...c, far: false }; break; }
    }
    for (const distance of FAR_DISTANCES) {
      if (found) break;
      for (const angle of FAR_DIRECTIONS) {
        const c = candidate(q.cx, q.cy, w, angle, distance);
        if (fits(c.box, q.i)) { found = { ...c, far: true }; break; }
      }
    }
    if (!found) continue;

    taken.push(found.box);
    let leader: PlacedLabel["leader"] = null;
    if (found.far) {
      // from the nearest point of the label box back to the edge of the dot
      const ex = Math.max(found.box.x0, Math.min(q.cx, found.box.x1));
      const ey = Math.max(found.box.y0, Math.min(q.cy, found.box.y1));
      const len = Math.hypot(ex - q.cx, ey - q.cy);
      leader = {
        x1: q.cx + ((ex - q.cx) / len) * (DOT_RADIUS + 1),
        y1: q.cy + ((ey - q.cy) / len) * (DOT_RADIUS + 1),
        x2: ex,
        y2: ey,
      };
    }
    placed.push({ country: q.country, x: found.x, y: found.y, anchor: found.anchor, leader });
  }
  return placed;
};

export const ReplacementScatter = ({ width, height, data, hoveredGroup }: ReplacementScatterProps) => {
  // the country whose dot is nearest the cursor, or null when the cursor is outside the plot.
  // A hook must run on every render, so it sits above the early return below
  const [hoveredCountry, setHoveredCountry] = useState<string | null>(null);

  const boundsWidth = width - MARGIN.left - MARGIN.right;
  const boundsHeight = height - MARGIN.top - MARGIN.bottom;
  if (boundsWidth <= 0 || boundsHeight <= 0) return null;

  const xScale = d3
    .scaleSymlog()
    .constant(SYMLOG_CONSTANT)
    .domain(X_DOMAIN)
    .range([0, boundsWidth]);
  const yScale = d3
    .scaleSymlog()
    .constant(SYMLOG_CONSTANT)
    .domain(Y_DOMAIN)
    .range([boundsHeight, 0]);

  // y = -x (fossil change exactly cancels low-carbon change, so total energy is unchanged)
  // inside the plotted domains: x from max(xMin, -yMax) to min(xMax, -yMin)
  const lineStart = Math.max(X_DOMAIN[0], -Y_DOMAIN[1]);
  const lineEnd = Math.min(X_DOMAIN[1], -Y_DOMAIN[0]);

  // the line's label sits 55% of the way from the origin to its upper-left end, in the
  // empty quadrant, rotated to the line's on-screen angle (the axes have different pixels
  // per unit, so the angle comes from the scales, not from the slope of -1)
  const LABEL_POSITION = 0.55;
  const lineLabelX = xScale(0) + LABEL_POSITION * (xScale(lineStart) - xScale(0));
  const lineLabelY = yScale(0) + LABEL_POSITION * (yScale(-lineStart) - yScale(0));
  const lineLabelAngle =
    (Math.atan2(yScale(-lineStart) - yScale(0), xScale(lineStart) - xScale(0)) * 180) / Math.PI +
    180; // +180 so the text reads left to right, not upside down

  const points = data.map((d) => ({
    country: d.country,
    cx: xScale(d.dLowCarbon),
    cy: yScale(d.dFossil),
    size: Math.abs(d.dLowCarbon) + Math.abs(d.dFossil),
    group: getChangeGroup(d),
    dLowCarbon: d.dLowCarbon,
    dFossil: d.dFossil,
    bySource: d.bySource,
  }));
  const pointOf = new Map(points.map((p) => [p.country, p]));
  // the line's label, shortened on narrow charts (same 360px cut-off as the 2020 note in
  // the indexed lines), and its rotated bounding box, kept clear of country labels
  const lineLabel = boundsWidth < 360 ? "total unchanged" : "total energy use unchanged";
  const lineLabelLength = lineLabel.length * 6.6; // bold 11px text is about 6.6px per character
  const theta = (lineLabelAngle * Math.PI) / 180;
  const halfW = (lineLabelLength / 2) * Math.abs(Math.cos(theta)) + 8 * Math.abs(Math.sin(theta));
  const halfH = (lineLabelLength / 2) * Math.abs(Math.sin(theta)) + 8 * Math.abs(Math.cos(theta));
  const lineLabelBox: Box = {
    x0: lineLabelX - halfW,
    y0: lineLabelY - halfH,
    x1: lineLabelX + halfW,
    y1: lineLabelY + halfH,
  };
  const labels = placeLabels(points, boundsWidth, boundsHeight, [lineLabelBox]);

  // --- hover ---
  // a hovered dot wins over a group hovered in the subtitle; with neither, everything is active
  const hovered = hoveredCountry === null ? null : (pointOf.get(hoveredCountry) ?? null);
  const isActive = (country: string) => {
    const p = pointOf.get(country);
    if (!p) return true;
    return hovered ? p.country === hovered.country : hoveredGroup ? p.group === hoveredGroup : true;
  };

  // --- tooltip ---
  // built from the hovered point on each render, not stored in state: the state stays the
  // country name, so the chart still redraws only when the nearest country changes
  const sourceRows = (sources: EnergySource[], bySource: Record<EnergySource, number>) =>
    sources
      .map((s) => ({ label: SOURCE_LABELS[s], value: bySource[s] }))
      // a change that rounds to zero would print as "+0": leave it out
      .filter((row) => Math.abs(row.value) >= 0.5);

  // room for the tooltip on each side of the hovered dot, out to the edge of the svg (the
  // margins count: the tooltip is html, so it can cover the axis labels)
  const roomLeft = hovered ? hovered.cx + MARGIN.left - TOOLTIP_OFFSET : 0;
  const roomRight = hovered ? boundsWidth - hovered.cx + MARGIN.right - TOOLTIP_OFFSET : 0;

  const interactionData: InteractionData | null = hovered && {
    xPos: hovered.cx,
    yPos: hovered.cy,
    // the tooltip goes on the side of the dot with more room, and on a phone, where neither
    // side fits it whole, it narrows to that room so the screen edge can't cut it
    flipX: roomLeft > roomRight,
    flipY: hovered.cy > boundsHeight / 2,
    maxWidth: Math.max(roomLeft, roomRight),
    title: hovered.country,
    subtitle: `${GROUP_TEXT[hovered.group]}, 2014–2024`,
    color: hovered.group === "added" ? COLOR_FOSSIL_ROSE : COLOR_FOSSIL_FELL,
    unit: "TWh",
    sections: [
      {
        label: "Fossil",
        value: hovered.dFossil,
        color: COLOR_FOSSIL_ROSE,
        rows: sourceRows(FOSSIL, hovered.bySource),
      },
      {
        label: "Low-carbon",
        value: hovered.dLowCarbon,
        color: COLOR_FOSSIL_FELL,
        rows: sourceRows(LOW_CARBON, hovered.bySource),
      },
      { label: "All energy", value: hovered.dFossil + hovered.dLowCarbon },
    ],
  };

  return (
    // two layers in one positioned wrapper: the svg chart, and an html layer on top of it
    // for the tooltip. display: block removes the gap an inline svg leaves under itself,
    // which would make the wrapper taller than the height the chart was given
    <div style={{ position: "relative", width, height }}>
    <svg width={width} height={height} style={{ display: "block" }}>
      <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
        {/* grid and tick labels */}
        {X_TICKS.map((t) => (
          <g key={`x${t}`} transform={`translate(${xScale(t)},0)`}>
            <line y1={0} y2={boundsHeight} stroke={t === 0 ? "#8c959f" : "#eaeef2"} />
            <text y={boundsHeight + 18} textAnchor="middle" fontSize={11} fill="#57606a">
              {formatTick(t)}
            </text>
          </g>
        ))}
        {Y_TICKS.map((t) => (
          <g key={`y${t}`} transform={`translate(0,${yScale(t)})`}>
            <line x1={0} x2={boundsWidth} stroke={t === 0 ? "#8c959f" : "#eaeef2"} />
            <text x={-8} dy="0.32em" textAnchor="end" fontSize={11} fill="#57606a">
              {formatTick(t)}
            </text>
          </g>
        ))}

        {/* "total energy use unchanged" line */}
        <line
          x1={xScale(lineStart)}
          y1={yScale(-lineStart)}
          x2={xScale(lineEnd)}
          y2={yScale(-lineEnd)}
          stroke={COLOR_TEXT}
          strokeWidth={1.25}
          strokeDasharray="5 4"
        />

        {/* leader lines for labels placed away from their dot; drawn before the dots */}
        {labels.map(
          (l) =>
            l.leader &&
            l.country !== hovered?.country && (
              <line
                key={`leader-${l.country}`}
                {...l.leader}
                stroke="#57606a"
                strokeWidth={1}
                opacity={isActive(l.country) ? 1 : DIMMED}
              />
            ),
        )}

        {/* dots: orange = fossil rose; green = fossil fell, filled if low-carbon grew by at
            least as much, hollow if the country used less energy overall */}
        {points.map((p) => (
          <circle
            key={p.country}
            cx={p.cx}
            cy={p.cy}
            r={DOT_RADIUS}
            fill={p.group === "added" ? COLOR_FOSSIL_ROSE : p.group === "replaced" ? COLOR_FOSSIL_FELL : "white"}
            fillOpacity={p.group === "usedLess" ? 1 : 0.85}
            stroke={p.group === "usedLess" ? COLOR_FOSSIL_FELL : "white"}
            strokeWidth={p.group === "usedLess" ? 2 : 1}
            opacity={isActive(p.country) ? 1 : DIMMED}
          />
        ))}

        {/* country labels, drawn after the dots so nothing paints over them */}
        {labels.map(
          (l) =>
            // the hovered country's label is hidden: the tooltip names it
            l.country !== hovered?.country && (
              <text
                key={l.country}
                x={l.x}
                y={l.y}
                dy="0.32em"
                textAnchor={l.anchor}
                fontSize={LABEL_FONT_SIZE}
                fill={COLOR_TEXT}
                opacity={isActive(l.country) ? 1 : DIMMED}
                {...halo}
              >
                {l.country}
              </text>
            ),
        )}

        <text
          transform={`translate(${lineLabelX},${lineLabelY}) rotate(${lineLabelAngle})`}
          dy={-5}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill={COLOR_TEXT}
          {...halo}
        >
          {lineLabel}
        </text>

        {/* axis titles */}
        <text x={boundsWidth / 2} y={boundsHeight + 40} textAnchor="middle" fontSize={12} fill={COLOR_TEXT}>
          Change in low-carbon energy, 2014–2024 (TWh) →
        </text>
        <text
          transform={`translate(${-48},${boundsHeight / 2}) rotate(-90)`}
          textAnchor="middle"
          fontSize={12}
          fill={COLOR_TEXT}
        >
          Change in fossil energy (TWh) →
        </text>

        {/* hover layer: drop lines to both axes and a ring around the dot (the values are in
            the tooltip). Only this layer is added or removed on hover; the dots above just
            change opacity */}
        {hovered && (
          <g>
            <line
              x1={hovered.cx}
              x2={hovered.cx}
              y1={hovered.cy + DOT_RADIUS + 3}
              y2={boundsHeight}
              stroke={COLOR_TEXT}
              strokeDasharray="2 3"
            />
            <line
              x1={0}
              x2={hovered.cx - DOT_RADIUS - 3}
              y1={hovered.cy}
              y2={hovered.cy}
              stroke={COLOR_TEXT}
              strokeDasharray="2 3"
            />
            <circle
              cx={hovered.cx}
              cy={hovered.cy}
              r={DOT_RADIUS + 3}
              fill="none"
              stroke={COLOR_TEXT}
              strokeWidth={1.5}
            />
          </g>
        )}

        {/* invisible rect over the whole plot, drawn last so it receives every mouse event.
            It finds the dot closest to the cursor, so a 5px dot never has to be hit exactly
            and there are no gaps to flicker in. fill="transparent" still catches the mouse;
            fill="none" would not */}
        <rect
          x={0}
          y={0}
          width={boundsWidth}
          height={boundsHeight}
          fill="transparent"
          onMouseMove={(e) => {
            // clientX and clientY are relative to the window; subtracting the rect's own
            // corner gives the cursor in the plot's coordinates, the same ones as cx and cy
            const rect = e.currentTarget.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const nearest = d3.least(points, (p) => Math.hypot(p.cx - mx, p.cy - my));
            // setting the same name again does not re-render, so the chart only redraws
            // when the nearest country changes, not on every pixel of movement
            setHoveredCountry(nearest ? nearest.country : null);
          }}
          onMouseLeave={() => setHoveredCountry(null)}
        />
      </g>
    </svg>

      {/* tooltip layer: laid over the bounds (not the whole svg), so a dot's cx and cy are
          also the tooltip's left and top. pointerEvents: none lets the mouse through to the
          hit rect underneath; without it the hover would never fire */}
      <div
        style={{
          position: "absolute",
          top: MARGIN.top,
          left: MARGIN.left,
          width: boundsWidth,
          height: boundsHeight,
          pointerEvents: "none",
        }}
      >
        <Tooltip interactionData={interactionData} />
      </div>
    </div>
  );
};
