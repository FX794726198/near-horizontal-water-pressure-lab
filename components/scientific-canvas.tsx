'use client';

import { Download, FileDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

export type PlotPoint = { x: number; y: number };

export type PlotSeries = {
  label: string;
  color: string;
  points: PlotPoint[];
  dash?: number[];
  width?: number;
  step?: boolean;
  marker?: 'circle' | 'square' | 'triangle';
};

export type PlotPanel = {
  label: string;
  xLabel: string;
  yLabel: string;
  series: PlotSeries[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  referenceLines?: Array<{
    axis: 'x' | 'y';
    value: number;
    color?: string;
    dash?: number[];
  }>;
  xTicks?: Array<{ value: number; label?: string }>;
};

type ScientificFigureProps = {
  panels: PlotPanel[];
  downloadName: string;
  ariaLabel: string;
  csvText?: string;
  className?: string;
};

const COLORS = {
  axis: '#2B2B2B',
  muted: '#73777C',
  grid: '#E3E4E1',
  background: '#FFFFFF',
};

function finitePoints(series: PlotSeries[]): PlotPoint[] {
  return series.flatMap((item) => item.points).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
}

function extent(values: number[]): [number, number] {
  if (!values.length) return [0, 1];
  let minimum = Math.min(...values);
  let maximum = Math.max(...values);
  if (minimum === maximum) {
    const padding = Math.max(Math.abs(minimum) * 0.05, 1);
    minimum -= padding;
    maximum += padding;
  }
  return [minimum, maximum];
}

function paddedDomain(domain: [number, number], includeZero = false): [number, number] {
  let minimum = domain[0];
  const maximum = domain[1];
  if (includeZero && minimum > 0) minimum = 0;
  const span = Math.max(maximum - minimum, 1e-12);
  return [minimum - span * 0.035, maximum + span * 0.055];
}

function niceNumber(value: number, round: boolean): number {
  const exponent = Math.floor(Math.log10(Math.abs(value) || 1));
  const fraction = value / 10 ** exponent;
  let niceFraction: number;
  if (round) {
    niceFraction = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  } else {
    niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  }
  return niceFraction * 10 ** exponent;
}

function ticks(minimum: number, maximum: number, count = 5): number[] {
  const range = niceNumber(maximum - minimum, false);
  const spacing = niceNumber(range / Math.max(count - 1, 1), true);
  const niceMinimum = Math.floor(minimum / spacing) * spacing;
  const niceMaximum = Math.ceil(maximum / spacing) * spacing;
  const values: number[] = [];
  for (let value = niceMinimum; value <= niceMaximum + spacing * 0.25; value += spacing) {
    values.push(Number(value.toPrecision(12)));
  }
  return values;
}

function formatTick(value: number): string {
  const absolute = Math.abs(value);
  if ((absolute > 0 && absolute < 0.001) || absolute >= 10000) return value.toExponential(1);
  if (absolute >= 100) return value.toFixed(0);
  if (absolute >= 10) return value.toFixed(1).replace(/\.0$/, '');
  return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function drawMarker(
  context: CanvasRenderingContext2D,
  type: NonNullable<PlotSeries['marker']>,
  x: number,
  y: number,
  size: number,
) {
  context.beginPath();
  if (type === 'square') {
    context.rect(x - size, y - size, size * 2, size * 2);
  } else if (type === 'triangle') {
    context.moveTo(x, y - size * 1.25);
    context.lineTo(x - size, y + size);
    context.lineTo(x + size, y + size);
    context.closePath();
  } else {
    context.arc(x, y, size, 0, Math.PI * 2);
  }
  context.fill();
}

function renderFigure(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  panels: PlotPanel[],
) {
  const density = width / 1000;
  const fontSize = Math.max(11, 13 * density);
  const smallFont = Math.max(10, 11.5 * density);
  const lineWidth = Math.max(1, 1.15 * density);
  context.save();
  context.fillStyle = COLORS.background;
  context.fillRect(0, 0, width, height);
  context.lineCap = 'round';
  context.lineJoin = 'round';

  const columns = panels.length === 1 || width < 680 ? 1 : 2;
  const rows = Math.ceil(panels.length / columns);
  const outerX = Math.max(12 * density, width * 0.018);
  const outerY = Math.max(12 * density, height * 0.025);
  const gapX = Math.max(34 * density, width * 0.045);
  const gapY = Math.max(30 * density, height * 0.07);
  const cellWidth = (width - outerX * 2 - gapX * (columns - 1)) / columns;
  const cellHeight = (height - outerY * 2 - gapY * (rows - 1)) / rows;

  panels.forEach((panel, panelIndex) => {
    const column = panelIndex % columns;
    const row = Math.floor(panelIndex / columns);
    const cellLeft = outerX + column * (cellWidth + gapX);
    const cellTop = outerY + row * (cellHeight + gapY);
    const leftMargin = Math.max(54 * density, cellWidth * 0.15);
    const rightMargin = Math.max(10 * density, cellWidth * 0.035);
    const legendAvailableWidth = cellWidth - leftMargin - rightMargin;
    context.font = `${smallFont}px Arial, Helvetica, sans-serif`;
    let legendRows = 1;
    let legendRowWidth = 0;
    panel.series.forEach((series) => {
      const entryWidth = 30 * density + context.measureText(series.label).width;
      if (legendRowWidth > 0 && legendRowWidth + entryWidth > legendAvailableWidth) {
        legendRows += 1;
        legendRowWidth = entryWidth;
      } else {
        legendRowWidth += entryWidth;
      }
    });
    const topMargin = Math.max(
      (38 + Math.max(0, legendRows - 1) * 15) * density,
      cellHeight * 0.16,
    );
    const bottomMargin = Math.max(44 * density, cellHeight * 0.19);
    const plotLeft = cellLeft + leftMargin;
    const plotTop = cellTop + topMargin;
    const plotWidth = cellWidth - leftMargin - rightMargin;
    const plotHeight = cellHeight - topMargin - bottomMargin;

    const points = finitePoints(panel.series);
    const xDomain = panel.xDomain ?? paddedDomain(extent(points.map((point) => point.x)));
    const yDomain = panel.yDomain ?? paddedDomain(extent(points.map((point) => point.y)), true);
    const [xMin, xMax] = xDomain;
    const [yMin, yMax] = yDomain;
    const toX = (value: number) => plotLeft + ((value - xMin) / Math.max(xMax - xMin, 1e-12)) * plotWidth;
    const toY = (value: number) => plotTop + plotHeight - ((value - yMin) / Math.max(yMax - yMin, 1e-12)) * plotHeight;

    context.fillStyle = COLORS.axis;
    context.font = `700 ${fontSize * 1.05}px Arial, Helvetica, sans-serif`;
    context.textAlign = 'left';
    context.textBaseline = 'top';
    context.fillText(panel.label, cellLeft, cellTop);

    let legendY = cellTop + fontSize * 1.55;
    let legendX = plotLeft;
    context.font = `${smallFont}px Arial, Helvetica, sans-serif`;
    panel.series.forEach((series) => {
      const labelWidth = context.measureText(series.label).width;
      const entryWidth = 30 * density + labelWidth;
      if (legendX > plotLeft && legendX + entryWidth > plotLeft + plotWidth) {
        legendX = plotLeft;
        legendY += 15 * density;
      }
      context.strokeStyle = series.color;
      context.lineWidth = Math.max(lineWidth, (series.width ?? 1.2) * density);
      context.setLineDash((series.dash ?? []).map((value) => value * density));
      context.beginPath();
      context.moveTo(legendX, legendY + smallFont * 0.45);
      context.lineTo(legendX + 19 * density, legendY + smallFont * 0.45);
      context.stroke();
      context.setLineDash([]);
      context.fillStyle = COLORS.axis;
      context.fillText(series.label, legendX + 24 * density, legendY);
      legendX += entryWidth;
    });

    const xTicks: Array<{ value: number; label?: string }> = panel.xTicks ?? ticks(xMin, xMax, 5)
      .filter((value) => value >= xMin - 1e-12 && value <= xMax + 1e-12)
      .map((value) => ({ value }));
    const yTicks = ticks(yMin, yMax, 5).filter((value) => value >= yMin - 1e-12 && value <= yMax + 1e-12);
    context.font = `${smallFont}px Arial, Helvetica, sans-serif`;
    context.textBaseline = 'middle';

    yTicks.forEach((value) => {
      const y = toY(value);
      context.strokeStyle = COLORS.grid;
      context.lineWidth = Math.max(0.6, 0.55 * density);
      context.beginPath();
      context.moveTo(plotLeft, y);
      context.lineTo(plotLeft + plotWidth, y);
      context.stroke();
      context.fillStyle = COLORS.muted;
      context.textAlign = 'right';
      context.fillText(formatTick(value), plotLeft - 8 * density, y);
    });

    xTicks.forEach((tick) => {
      const x = toX(tick.value);
      context.fillStyle = COLORS.muted;
      context.textAlign = 'center';
      context.fillText(tick.label ?? formatTick(tick.value), x, plotTop + plotHeight + 15 * density);
    });

    context.strokeStyle = COLORS.axis;
    context.lineWidth = Math.max(0.9, 0.8 * density);
    context.beginPath();
    context.moveTo(plotLeft, plotTop);
    context.lineTo(plotLeft, plotTop + plotHeight);
    context.lineTo(plotLeft + plotWidth, plotTop + plotHeight);
    context.stroke();

    panel.referenceLines?.forEach((line) => {
      context.strokeStyle = line.color ?? COLORS.muted;
      context.lineWidth = Math.max(0.7, 0.7 * density);
      context.setLineDash((line.dash ?? [3, 3]).map((value) => value * density));
      context.beginPath();
      if (line.axis === 'x') {
        const x = toX(line.value);
        context.moveTo(x, plotTop);
        context.lineTo(x, plotTop + plotHeight);
      } else {
        const y = toY(line.value);
        context.moveTo(plotLeft, y);
        context.lineTo(plotLeft + plotWidth, y);
      }
      context.stroke();
      context.setLineDash([]);
    });

    context.save();
    context.beginPath();
    context.rect(plotLeft, plotTop, plotWidth, plotHeight);
    context.clip();
    panel.series.forEach((series) => {
      const seriesPoints = series.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
      if (!seriesPoints.length) return;
      context.strokeStyle = series.color;
      context.fillStyle = series.color;
      context.lineWidth = Math.max(lineWidth, (series.width ?? 1.2) * density);
      context.setLineDash((series.dash ?? []).map((value) => value * density));
      context.beginPath();
      seriesPoints.forEach((point, index) => {
        const x = toX(point.x);
        const y = toY(point.y);
        if (index === 0) context.moveTo(x, y);
        else if (series.step) {
          const previous = seriesPoints[index - 1];
          context.lineTo(x, toY(previous.y));
          context.lineTo(x, y);
        } else context.lineTo(x, y);
      });
      context.stroke();
      context.setLineDash([]);
      if (series.marker) {
        const stride = Math.max(1, Math.ceil(seriesPoints.length / 12));
        seriesPoints.forEach((point, index) => {
          if (index % stride === 0 || index === seriesPoints.length - 1) {
            drawMarker(context, series.marker!, toX(point.x), toY(point.y), Math.max(1.8, 2.1 * density));
          }
        });
      }
    });
    context.restore();

    context.fillStyle = COLORS.axis;
    context.font = `${fontSize}px Arial, Helvetica, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    context.fillText(panel.xLabel, plotLeft + plotWidth / 2, cellTop + cellHeight);
    context.save();
    context.translate(cellLeft + fontSize * 0.45, plotTop + plotHeight / 2);
    context.rotate(-Math.PI / 2);
    context.textBaseline = 'top';
    context.fillText(panel.yLabel, 0, 0);
    context.restore();
  });
  context.restore();
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function ScientificFigure({
  panels,
  downloadName,
  ariaLabel,
  csvText,
  className,
}: ScientificFigureProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 900, height: panels.length > 2 ? 720 : 430 });
  const aspect = panels.length > 2 ? 1.28 : 2.05;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const width = Math.max(320, element.clientWidth);
      const stackedHeight = panels.length * Math.max(300, Math.min(370, width * 0.9));
      setSize({
        width,
        height: width < 680 ? Math.max(350, stackedHeight) : Math.max(330, width / aspect),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [aspect, panels.length]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    renderFigure(context, size.width, size.height, panels);
  }, [panels, size]);

  const textualSummary = useMemo(
    () => panels.map((panel) => `${panel.label} ${panel.xLabel} 与 ${panel.yLabel}`).join('；'),
    [panels],
  );

  const exportPng = () => {
    const width = 4320;
    const height = Math.round(width / aspect);
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = width;
    exportCanvas.height = height;
    const context = exportCanvas.getContext('2d');
    if (!context) return;
    renderFigure(context, width, height, panels);
    exportCanvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, `${downloadName}.png`);
    }, 'image/png');
  };

  const exportCsv = () => {
    if (!csvText) return;
    downloadBlob(
      new Blob([`\uFEFF${csvText}`], { type: 'text/csv;charset=utf-8' }),
      `${downloadName}.csv`,
    );
  };

  return (
    <div className={className}>
      <div className="mb-2 flex items-center justify-end gap-2">
        {csvText ? (
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <FileDown data-icon="inline-start" />
            导出 CSV
          </Button>
        ) : null}
        <Button variant="outline" size="sm" onClick={exportPng}>
          <Download data-icon="inline-start" />
          下载 PNG
        </Button>
      </div>
      <div ref={containerRef} className="min-w-0 overflow-hidden rounded-lg border border-[#DBDEDA] bg-white">
        <canvas ref={canvasRef} role="img" aria-label={ariaLabel} className="block max-w-full" />
      </div>
      <p className="sr-only">{textualSummary}</p>
    </div>
  );
}
