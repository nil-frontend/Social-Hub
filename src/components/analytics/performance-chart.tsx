"use client";

import React, { useState, useRef } from "react";
import type { TimelinePoint, TimeRangeOption } from "@/types/analytics";
import { AppleCard } from "@/components/ui/apple/card";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { TrendingUp } from "lucide-react";

interface PerformanceChartProps {
  timeline: TimelinePoint[];
  timeRange: TimeRangeOption;
  onTimeRangeChange: (range: TimeRangeOption) => void;
}

export const PerformanceChart: React.FC<PerformanceChartProps> = ({
  timeline,
  timeRange,
  onTimeRangeChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // Platform line toggles
  const [showYouTube, setShowYouTube] = useState(true);
  const [showFacebook, setShowFacebook] = useState(true);
  const [showInstagram, setShowInstagram] = useState(true);

  // Dimensions
  const svgWidth = 900;
  const svgHeight = 280;
  const padding = { top: 20, right: 30, bottom: 40, left: 50 };

  const chartWidth = svgWidth - padding.left - padding.right;
  const chartHeight = svgHeight - padding.top - padding.bottom;

  // Max value calculation
  const maxVal = Math.max(
    ...timeline.map((pt) => {
      let m = 0;
      if (showYouTube) m = Math.max(m, pt.youtube);
      if (showFacebook) m = Math.max(m, pt.facebook);
      if (showInstagram) m = Math.max(m, pt.instagram);
      return m;
    }),
    10 // Minimum scale
  );

  // Coordinate scales
  const getX = (idx: number) => {
    if (timeline.length <= 1) return padding.left + chartWidth / 2;
    return padding.left + (idx / (timeline.length - 1)) * chartWidth;
  };

  const getY = (val: number) => {
    const clamped = Math.min(val, maxVal);
    return padding.top + chartHeight - (clamped / maxVal) * chartHeight;
  };

  // Generate monotone cubic Bézier path (prevents curve overshoot below y=0 baseline)
  const buildSmoothPath = (values: number[]) => {
    if (values.length === 0) return "";
    const pts = values.map((val, idx) => ({ x: getX(idx), y: getY(val) }));
    const n = pts.length;
    if (n === 1) return `M ${pts[0].x} ${pts[0].y}`;
    if (n === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

    const dxs: number[] = [];
    const ms: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = pts[i + 1].x - pts[i].x;
      const dy = pts[i + 1].y - pts[i].y;
      dxs.push(dx);
      ms.push(dx !== 0 ? dy / dx : 0);
    }

    const tangents: number[] = new Array(n).fill(0);
    tangents[0] = ms[0];
    tangents[n - 1] = ms[n - 2];

    for (let i = 1; i < n - 1; i++) {
      const m0 = ms[i - 1];
      const m1 = ms[i];
      if (m0 * m1 <= 0) {
        tangents[i] = 0;
      } else {
        const dx0 = dxs[i - 1];
        const dx1 = dxs[i];
        const common = dx0 + dx1;
        tangents[i] = (3 * common) / ((common + dx1) / m0 + (common + dx0) / m1);
      }
    }

    const minY = padding.top;
    const maxY = padding.top + chartHeight;
    const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));

    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < n - 1; i++) {
      const dx = dxs[i] / 3;
      const cp1x = pts[i].x + dx;
      const cp1y = clampY(pts[i].y + tangents[i] * dx);
      const cp2x = pts[i + 1].x - dx;
      const cp2y = clampY(pts[i + 1].y - tangents[i + 1] * dx);
      d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${pts[i + 1].x} ${pts[i + 1].y}`;
    }
    return d;
  };

  // Generate Area Path (closing at bottom)
  const buildAreaPath = (values: number[]) => {
    const linePath = buildSmoothPath(values);
    if (!linePath) return "";
    const startX = getX(0);
    const endX = getX(values.length - 1);
    const bottomY = padding.top + chartHeight;
    return `${linePath} L ${endX} ${bottomY} L ${startX} ${bottomY} Z`;
  };

  const ytValues = timeline.map((pt) => pt.youtube);
  const fbValues = timeline.map((pt) => pt.facebook);
  const igValues = timeline.map((pt) => pt.instagram);

  // Handle Mouse Over for Tooltip
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!containerRef.current || timeline.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const relX = (clientX / rect.width) * svgWidth;

    const boundedX = Math.max(padding.left, Math.min(padding.left + chartWidth, relX));
    const ratio = (boundedX - padding.left) / chartWidth;
    const idx = Math.round(ratio * (timeline.length - 1));

    if (idx >= 0 && idx < timeline.length) {
      setHoverIndex(idx);
    }
  };

  const handleMouseLeave = () => {
    setHoverIndex(null);
  };

  // Grid tick marks
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((pct) => ({
    val: Math.round(pct * maxVal),
    y: padding.top + chartHeight - pct * chartHeight,
  }));

  // X-axis label spacing (show ~5 to 7 labels)
  const xStep = Math.max(1, Math.floor(timeline.length / 6));

  const hoveredPoint = hoverIndex !== null ? timeline[hoverIndex] : null;

  return (
    <AppleCard variant="canvas" className="p-4 sm:p-6 space-y-5 shadow-apple-soft">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-apple-ink flex flex-wrap items-center gap-2">
            <span>Audience View Trajectory</span>
            <span className="text-[11px] text-apple-ink-muted font-normal">
              (Live Cross-Platform Streaming Data)
            </span>
          </h3>
          <p className="text-xs text-apple-ink-muted">
            Daily views aggregated across connected YouTube, Facebook, and Instagram drops.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Time Range Selector */}
          <div className="flex items-center bg-apple-parchment p-0.5 rounded-xl border border-apple-hairline text-xs font-medium">
            <button
              type="button"
              onClick={() => onTimeRangeChange("7d")}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                timeRange === "7d"
                  ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              7D
            </button>
            <button
              type="button"
              onClick={() => onTimeRangeChange("30d")}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                timeRange === "30d"
                  ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              30D
            </button>
            <button
              type="button"
              onClick={() => onTimeRangeChange("90d")}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                timeRange === "90d"
                  ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              90D
            </button>
            <button
              type="button"
              onClick={() => onTimeRangeChange("all")}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                timeRange === "all"
                  ? "bg-apple-canvas text-apple-ink font-semibold shadow-2xs"
                  : "text-apple-ink-muted hover:text-apple-ink"
              }`}
            >
              All
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Platform Legend / Filters */}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => setShowYouTube(!showYouTube)}
          className={`px-3 py-1 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 cursor-pointer ${
            showYouTube
              ? "bg-red-50 text-red-700 border-red-200 shadow-2xs"
              : "bg-apple-canvas text-apple-ink-muted/50 border-apple-hairline"
          }`}
        >
          <PlatformIcon platform="youtube" variant="brand" className="w-3.5 h-3.5" />
          <span>YouTube</span>
        </button>

        <button
          type="button"
          onClick={() => setShowFacebook(!showFacebook)}
          className={`px-3 py-1 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 cursor-pointer ${
            showFacebook
              ? "bg-blue-50 text-blue-700 border-blue-200 shadow-2xs"
              : "bg-apple-canvas text-apple-ink-muted/50 border-apple-hairline"
          }`}
        >
          <PlatformIcon platform="facebook" variant="brand" className="w-3.5 h-3.5" />
          <span>Facebook</span>
        </button>

        <button
          type="button"
          onClick={() => setShowInstagram(!showInstagram)}
          className={`px-3 py-1 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 cursor-pointer ${
            showInstagram
              ? "bg-pink-50 text-pink-700 border-pink-200 shadow-2xs"
              : "bg-apple-canvas text-apple-ink-muted/50 border-apple-hairline"
          }`}
        >
          <PlatformIcon platform="instagram" variant="brand" className="w-3.5 h-3.5" />
          <span>Instagram</span>
        </button>
      </div>

      {/* SVG Canvas Area (horizontally scrollable on narrow screens so labels stay legible, with touch & mouse support) */}
      <div ref={containerRef} className="relative w-full overflow-x-auto select-none">
        <div className="relative min-w-[540px] sm:min-w-0">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto cursor-crosshair touch-pan-x"
            onMouseMove={handleMouseMove}
            onPointerMove={(e) => handleMouseMove(e as unknown as React.MouseEvent<SVGSVGElement>)}
            onPointerDown={(e) => handleMouseMove(e as unknown as React.MouseEvent<SVGSVGElement>)}
            onMouseLeave={handleMouseLeave}
          >
          <defs>
            {/* Gradients for area fills */}
            <linearGradient id="yt-gradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0.0" />
            </linearGradient>

            <linearGradient id="fb-gradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1877f2" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#1877f2" stopOpacity="0.0" />
            </linearGradient>

            <linearGradient id="ig-gradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e1306c" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#e1306c" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid lines */}
          {yTicks.map((tick, i) => (
            <g key={i}>
              <line
                x1={padding.left}
                y1={tick.y}
                x2={svgWidth - padding.right}
                y2={tick.y}
                stroke="#000"
                strokeOpacity="0.06"
                strokeDasharray="4 4"
              />
              <text
                x={padding.left - 10}
                y={tick.y + 3}
                textAnchor="end"
                className="text-[10px] fill-apple-ink-muted font-mono"
              >
                {tick.val >= 1000 ? `${(tick.val / 1000).toFixed(1)}k` : tick.val}
              </text>
            </g>
          ))}

          {/* X Axis Labels */}
          {timeline.map((pt, i) => {
            if (i % xStep !== 0 && i !== timeline.length - 1) return null;
            const x = getX(i);
            return (
              <text
                key={i}
                x={x}
                y={svgHeight - 12}
                textAnchor="middle"
                className="text-[10px] fill-apple-ink-muted font-medium"
              >
                {pt.date}
              </text>
            );
          })}

          {/* Area Fills */}
          {showYouTube && (
            <path d={buildAreaPath(ytValues)} fill="url(#yt-gradient)" />
          )}
          {showFacebook && (
            <path d={buildAreaPath(fbValues)} fill="url(#fb-gradient)" />
          )}
          {showInstagram && (
            <path d={buildAreaPath(igValues)} fill="url(#ig-gradient)" />
          )}

          {/* Curved Line Strokes */}
          {showYouTube && (
            <path
              d={buildSmoothPath(ytValues)}
              fill="none"
              stroke="#ef4444"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
          {showFacebook && (
            <path
              d={buildSmoothPath(fbValues)}
              fill="none"
              stroke="#1877f2"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
          {showInstagram && (
            <path
              d={buildSmoothPath(igValues)}
              fill="none"
              stroke="#e1306c"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          {/* Hover Crosshair & Data Indicator Dots */}
          {hoverIndex !== null && (
            <g>
              <line
                x1={getX(hoverIndex)}
                y1={padding.top}
                x2={getX(hoverIndex)}
                y2={padding.top + chartHeight}
                stroke="#1d1d1f"
                strokeOpacity="0.4"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />

              {showYouTube && (
                <circle
                  cx={getX(hoverIndex)}
                  cy={getY(ytValues[hoverIndex])}
                  r="5"
                  fill="#ef4444"
                  stroke="#fff"
                  strokeWidth="2"
                  className="shadow-sm"
                />
              )}

              {showFacebook && (
                <circle
                  cx={getX(hoverIndex)}
                  cy={getY(fbValues[hoverIndex])}
                  r="5"
                  fill="#1877f2"
                  stroke="#fff"
                  strokeWidth="2"
                  className="shadow-sm"
                />
              )}

              {showInstagram && (
                <circle
                  cx={getX(hoverIndex)}
                  cy={getY(igValues[hoverIndex])}
                  r="5"
                  fill="#e1306c"
                  stroke="#fff"
                  strokeWidth="2"
                  className="shadow-sm"
                />
              )}
            </g>
          )}
        </svg>

        {/* Floating Tooltip Card */}
        {hoveredPoint && hoverIndex !== null && (
          <div
            className="absolute top-2 pointer-events-none p-3 rounded-xl bg-apple-canvas/95 backdrop-blur-md border border-apple-hairline shadow-apple-card text-xs space-y-1.5 z-20 transition-all duration-75"
            style={{
              left: `${Math.min(
                80,
                Math.max(15, (getX(hoverIndex) / svgWidth) * 100)
              )}%`,
              transform: "translateX(-50%)",
            }}
          >
            <p className="font-semibold text-apple-ink border-b border-apple-hairline pb-1">
              {hoveredPoint.date}
            </p>

            <div className="space-y-1 font-mono text-[11px]">
              {showYouTube && (
                <div className="flex items-center justify-between gap-4 text-red-700">
                  <span className="flex items-center gap-1 font-sans">
                    <PlatformIcon platform="youtube" variant="brand" className="w-2.5 h-2.5" />
                    <span>YouTube</span>
                  </span>
                  <span className="font-bold">{hoveredPoint.youtube.toLocaleString()} views</span>
                </div>
              )}

              {showFacebook && (
                <div className="flex items-center justify-between gap-4 text-blue-700">
                  <span className="flex items-center gap-1 font-sans">
                    <PlatformIcon platform="facebook" variant="brand" className="w-2.5 h-2.5" />
                    <span>Facebook</span>
                  </span>
                  <span className="font-bold">{hoveredPoint.facebook.toLocaleString()} views</span>
                </div>
              )}

              {showInstagram && (
                <div className="flex items-center justify-between gap-4 text-pink-700">
                  <span className="flex items-center gap-1 font-sans">
                    <PlatformIcon platform="instagram" variant="brand" className="w-2.5 h-2.5" />
                    <span>Instagram</span>
                  </span>
                  <span className="font-bold">{hoveredPoint.instagram.toLocaleString()} views</span>
                </div>
              )}
            </div>
          </div>
        )}
        </div>
      </div>
    </AppleCard>
  );
};
