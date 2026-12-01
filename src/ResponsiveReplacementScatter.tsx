import { useRef } from "react";
import { useDimensions } from "./use-dimensions";
import { ReplacementScatter } from "./ReplacementScatter";
import type { ChangeGroup, CountryChange } from "./derive";

type ResponsiveReplacementScatterProps = {
  data: CountryChange[];
  // passed straight through to the chart; the wrapper only adds width and height
  hoveredGroup: ChangeGroup | null;
};

// measures its own div and hands width and height to the plain chart;
// the height must be explicit, or the div collapses to 0 and nothing renders
export const ResponsiveReplacementScatter = ({ data, hoveredGroup }: ResponsiveReplacementScatterProps) => {
  const chartRef = useRef<HTMLDivElement>(null);
  const { width, height } = useDimensions(chartRef);

  return (
    <div ref={chartRef} style={{ width: "100%", height: 460 }}>
      <ReplacementScatter width={width} height={height} data={data} hoveredGroup={hoveredGroup} />
    </div>
  );
};
