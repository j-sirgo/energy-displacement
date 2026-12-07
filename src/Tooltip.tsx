import * as d3 from "d3";

// one line of the tooltip: a label and a value
export type TooltipRow = { label: string; value: number };

// a headed group of rows; the header carries the group's own total
export type TooltipSection = TooltipRow & {
  color?: string; // header color, to match the chart's encoding
  rows?: TooltipRow[];
};

// everything the tooltip needs to draw itself, in one object, so the component's props
// stay the same as the content grows. null means "nothing hovered"
export type InteractionData = {
  // anchor point (the hovered mark), in the overlay's coordinates
  xPos: number;
  yPos: number;
  // which side of the anchor has less room: the tooltip goes to the other side
  flipX: boolean;
  flipY: boolean;
  title: string;
  subtitle?: string;
  color?: string; // border color, to tie the tooltip to its mark
  unit: string;
  sections: TooltipSection[];
};

type TooltipProps = { interactionData: InteractionData | null };

const OFFSET = 14; // px between the mark and the tooltip's corner

// formatted here, not in each chart, so every tooltip shows numbers the same way: +210, −563
const formatValue = d3.format("+,.0f");

export const Tooltip = ({ interactionData }: TooltipProps) => {
  if (!interactionData) return null;

  const { xPos, yPos, flipX, flipY, title, subtitle, color, unit, sections } = interactionData;

  // translate by the tooltip's own size (-100%) to flip it, so its width and height never
  // have to be measured
  const shiftX = flipX ? `calc(-100% - ${OFFSET}px)` : `${OFFSET}px`;
  const shiftY = flipY ? `calc(-100% - ${OFFSET}px)` : `${OFFSET}px`;

  return (
    <div
      className="tooltip"
      role="tooltip"
      style={{ left: xPos, top: yPos, transform: `translate(${shiftX}, ${shiftY})`, borderColor: color }}
    >
      <div className="tooltip-title">{title}</div>
      {subtitle && <div className="tooltip-subtitle">{subtitle}</div>}
      {sections.map((section) => (
        <dl key={section.label} className="tooltip-section">
          <dt className="tooltip-head" style={{ color: section.color }}>
            {section.label}
          </dt>
          <dd className="tooltip-head" style={{ color: section.color }}>
            {formatValue(section.value)} {unit}
          </dd>
          {section.rows?.map((row) => (
            // one row is a dt and dd pair; the wrapper is display: contents in the css, so
            // the pair lands in the section's two-column grid
            <div key={row.label} className="tooltip-row">
              <dt>{row.label}</dt>
              <dd>{formatValue(row.value)}</dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
};
