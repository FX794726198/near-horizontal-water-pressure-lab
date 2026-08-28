'use client';

import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { PALETTE, type BaseParameters, type ProfileResult } from '@/lib/hydraulic-model';

type SlopeSchematicProps = {
  params: BaseParameters;
  profile: ProfileResult;
  segmentKMPerS?: readonly number[];
  scenarioLabel?: string;
  downloadName?: string;
};

const COLORS = {
  ink: '#2B302D',
  muted: '#6F7772',
  grid: '#D9DDDA',
  aquitard: '#E7E4DE',
  aquitardDark: '#D7D4CE',
  aquifer: '#EFE9DD',
  water: '#80B8CC',
  confined: '#5F9CB3',
  fine: '#8EA8C9',
  medium: '#8DB6A8',
  coarse: '#D8AA82',
  white: '#FFFFFF',
};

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

function formatK(value: number): string {
  return `${(value * 1e6).toFixed(2)}×10⁻⁶`;
}

function segmentColor(value: number, reference: number): string {
  const ratio = value / reference;
  if (ratio <= 0.75) return COLORS.fine;
  if (ratio >= 1.5) return COLORS.coarse;
  return COLORS.medium;
}

function segmentDescriptor(value: number, reference: number): string {
  const ratio = value / reference;
  if (ratio <= 0.75) return '低渗段';
  if (ratio >= 1.5) return '高渗段';
  return '基准渗透段';
}

function renderSlopeModel(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  params: BaseParameters,
  profile: ProfileResult,
  segmentKMPerS: readonly number[],
  scenarioLabel: string,
  verticalExaggeration: number,
) {
  const density = width / 1200;
  const compact = width < 680;
  const font = Math.max(10, 13 * density);
  const small = Math.max(9, 11 * density);
  const alpha = (params.alphaDeg * Math.PI) / 180;
  const projectedLength = params.slopeLengthM * Math.cos(alpha);
  const thickness = params.aquiferThicknessM;
  const rearRoof = projectedLength * Math.tan(alpha) + thickness;
  const extraAtRear = thickness * 1.2;
  const groundAt = (x: number) => {
    const t = Math.min(Math.max(x / projectedLength, 0), 1);
    const bottom = (projectedLength - x) * Math.tan(alpha);
    return bottom + thickness + extraAtRear * (1 - t) ** 1.5;
  };
  const yMaximum = Math.max(
    groundAt(0),
    ...profile.headM.filter(Number.isFinite),
    rearRoof + thickness * 0.2,
  );
  const yMinimum = -Math.max(thickness * 0.34, yMaximum * 0.08);

  context.save();
  context.fillStyle = COLORS.white;
  context.fillRect(0, 0, width, height);
  context.lineCap = 'round';
  context.lineJoin = 'round';

  const left = Math.max(70 * density, width * 0.075);
  const right = Math.max(38 * density, width * 0.04);
  const top = Math.max(58 * density, height * 0.17);
  const bottomMargin = Math.max(54 * density, height * 0.16);
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottomMargin;
  const baseScale = Math.min(
    plotWidth / Math.max(projectedLength, 1e-9),
    plotHeight / Math.max((yMaximum - yMinimum) * verticalExaggeration, 1e-9),
  );
  const xScale = baseScale;
  const yScale = baseScale * verticalExaggeration;
  const actualPlotWidth = projectedLength * xScale;
  const actualPlotHeight = (yMaximum - yMinimum) * yScale;
  const xOffset = left + Math.max(0, (plotWidth - actualPlotWidth) * 0.5);
  const yOffset = top + Math.max(0, (plotHeight - actualPlotHeight) * 0.55);
  const toX = (x: number) => xOffset + x * xScale;
  const toY = (y: number) => yOffset + (yMaximum - y) * yScale;

  context.fillStyle = COLORS.ink;
  context.font = `700 ${font * 1.05}px Arial, Helvetica, sans-serif`;
  context.textAlign = 'left';
  context.textBaseline = 'top';
  context.fillText('(a)', left - 42 * density, 16 * density);

  const legendY = 18 * density;
  const legendItems = [
    { label: compact ? '隔水' : '隔水层', fill: COLORS.aquitard },
    { label: compact ? '潜水' : '潜水饱和区', fill: COLORS.water },
    { label: compact ? '承压' : '承压含水层', fill: COLORS.confined },
    { label: compact ? '水头' : '水头线', fill: PALETTE.direct, line: true },
  ];
  let legendX = left + 18 * density;
  context.font = `${small}px Arial, Helvetica, sans-serif`;
  legendItems.forEach((item) => {
    context.fillStyle = item.fill;
    if (item.line) {
      context.strokeStyle = item.fill;
      context.lineWidth = Math.max(1, 1.35 * density);
      context.setLineDash([6 * density, 4 * density]);
      context.beginPath();
      context.moveTo(legendX, legendY + 5 * density);
      context.lineTo(legendX + 18 * density, legendY + 5 * density);
      context.stroke();
      context.setLineDash([]);
    } else {
      context.fillRect(legendX, legendY, 17 * density, 10 * density);
      context.strokeStyle = COLORS.white;
      context.strokeRect(legendX, legendY, 17 * density, 10 * density);
    }
    context.fillStyle = COLORS.ink;
    context.fillText(item.label, legendX + 23 * density, legendY - 1 * density);
    legendX += 33 * density + context.measureText(item.label).width;
  });

  if (!compact) {
    context.fillStyle = COLORS.muted;
    context.textAlign = 'right';
    context.fillText(
      `${scenarioLabel} · 纵向${verticalExaggeration === 1 ? '等比' : `放大 ×${verticalExaggeration.toFixed(0)}`}`,
      width - right,
      legendY - 1 * density,
    );
  }

  // Lower aquitard.
  context.beginPath();
  context.moveTo(toX(0), toY(projectedLength * Math.tan(alpha)));
  context.lineTo(toX(projectedLength), toY(0));
  context.lineTo(toX(projectedLength), toY(yMinimum));
  context.lineTo(toX(0), toY(yMinimum));
  context.closePath();
  context.fillStyle = COLORS.aquitardDark;
  context.fill();

  // Aquifer base fill. K(x) is encoded separately so color is not mistaken for lithologic thickness.
  context.beginPath();
  context.moveTo(toX(0), toY(projectedLength * Math.tan(alpha)));
  context.lineTo(toX(projectedLength), toY(0));
  context.lineTo(toX(projectedLength), toY(thickness));
  context.lineTo(toX(0), toY(rearRoof));
  context.closePath();
  context.fillStyle = COLORS.aquifer;
  context.fill();

  // Visible material/K(x) zoning. The tint encodes conductivity only; segment
  // boundaries remain hydraulic-property interfaces rather than impermeable walls.
  for (let segment = 0; segment < 3; segment += 1) {
    const x0 = (projectedLength * segment) / 3;
    const x1 = (projectedLength * (segment + 1)) / 3;
    const b0 = (projectedLength - x0) * Math.tan(alpha);
    const b1 = (projectedLength - x1) * Math.tan(alpha);
    context.beginPath();
    context.moveTo(toX(x0), toY(b0));
    context.lineTo(toX(x1), toY(b1));
    context.lineTo(toX(x1), toY(b1 + thickness));
    context.lineTo(toX(x0), toY(b0 + thickness));
    context.closePath();
    context.globalAlpha = 0.24;
    context.fillStyle = segmentColor(segmentKMPerS[segment], params.referenceKMPerS);
    context.fill();
    context.globalAlpha = 1;
  }

  // Upper aquitard/slide mass.
  const surfaceSamples = 120;
  context.beginPath();
  for (let i = 0; i <= surfaceSamples; i += 1) {
    const x = (projectedLength * i) / surfaceSamples;
    const y = groundAt(x);
    if (i === 0) context.moveTo(toX(x), toY(y));
    else context.lineTo(toX(x), toY(y));
  }
  for (let i = surfaceSamples; i >= 0; i -= 1) {
    const x = (projectedLength * i) / surfaceSamples;
    const roof = (projectedLength - x) * Math.tan(alpha) + thickness;
    context.lineTo(toX(x), toY(roof));
  }
  context.closePath();
  context.fillStyle = COLORS.aquitard;
  context.fill();

  const stride = Math.max(1, Math.floor(profile.xM.length / 320));
  const sampled = profile.xM
    .map((x, index) => ({ x, index }))
    .filter((_, index) => index % stride === 0 || index === profile.xM.length - 1);

  // Saturated portion inside the aquifer.
  context.beginPath();
  sampled.forEach(({ x, index }, sampleIndex) => {
    const roof = profile.roofM[index];
    const waterTop = Math.min(profile.headM[index], roof);
    if (sampleIndex === 0) context.moveTo(toX(x), toY(waterTop));
    else context.lineTo(toX(x), toY(waterTop));
  });
  [...sampled].reverse().forEach(({ x, index }) => {
    context.lineTo(toX(x), toY(profile.bottomM[index]));
  });
  context.closePath();
  context.globalAlpha = 0.46;
  context.fillStyle = COLORS.water;
  context.fill();
  context.globalAlpha = 1;

  // Confined intervals are shown inside the aquifer only. H above the roof is pressure potential,
  // not a free-water body, so the roof-to-head area is deliberately left unfilled.
  profile.confinedIntervalsProjectedM.forEach(([start, end]) => {
    const b0 = (projectedLength - start) * Math.tan(alpha);
    const b1 = (projectedLength - end) * Math.tan(alpha);
    context.beginPath();
    context.moveTo(toX(start), toY(b0));
    context.lineTo(toX(end), toY(b1));
    context.lineTo(toX(end), toY(b1 + thickness));
    context.lineTo(toX(start), toY(b0 + thickness));
    context.closePath();
    context.globalAlpha = 0.42;
    context.fillStyle = COLORS.confined;
    context.fill();
    context.globalAlpha = 1;
  });

  // Stratum boundaries and ground line.
  const drawPolyline = (values: Array<[number, number]>, color: string, lineWidth: number) => {
    context.strokeStyle = color;
    context.lineWidth = Math.max(0.8, lineWidth * density);
    context.beginPath();
    values.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(toX(x), toY(y));
      else context.lineTo(toX(x), toY(y));
    });
    context.stroke();
  };
  drawPolyline(
    [[0, projectedLength * Math.tan(alpha)], [projectedLength, 0]],
    COLORS.ink,
    1.05,
  );
  drawPolyline(
    [[0, rearRoof], [projectedLength, thickness]],
    '#43534D',
    1.5,
  );
  drawPolyline(
    Array.from({ length: surfaceSamples + 1 }, (_, i) => {
      const x = (projectedLength * i) / surfaceSamples;
      return [x, groundAt(x)] as [number, number];
    }),
    COLORS.ink,
    1.25,
  );

  // Water-head line.
  context.strokeStyle = PALETTE.direct;
  context.lineWidth = Math.max(1.1, 1.55 * density);
  context.setLineDash([7 * density, 4 * density]);
  context.beginPath();
  sampled.forEach(({ x, index }, sampleIndex) => {
    if (sampleIndex === 0) context.moveTo(toX(x), toY(profile.headM[index]));
    else context.lineTo(toX(x), toY(profile.headM[index]));
  });
  context.stroke();
  context.setLineDash([]);

  // Rear crack and toe datum.
  context.strokeStyle = COLORS.ink;
  context.lineWidth = Math.max(0.9, density);
  context.beginPath();
  context.moveTo(toX(0), toY(yMinimum));
  context.lineTo(toX(0), toY(groundAt(0) + thickness * 0.08));
  context.moveTo(toX(0), toY(0));
  context.lineTo(toX(projectedLength) + 18 * density, toY(0));
  context.stroke();

  // K(x) encoding band, interfaces, and labels.
  context.font = `600 ${small}px Arial, Helvetica, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  for (let segment = 0; segment < 3; segment += 1) {
    const x0 = (projectedLength * segment) / 3;
    const x1 = (projectedLength * (segment + 1)) / 3;
    const xMid = 0.5 * (x0 + x1);
    const bottomMid = (projectedLength - xMid) * Math.tan(alpha);
    const b0 = (projectedLength - x0) * Math.tan(alpha);
    const b1 = (projectedLength - x1) * Math.tan(alpha);
    const bandOffset = Math.max(3, 6 * density);
    const bandHeight = Math.max(10, 14 * density);
    context.beginPath();
    context.moveTo(toX(x0), toY(b0) + bandOffset);
    context.lineTo(toX(x1), toY(b1) + bandOffset);
    context.lineTo(toX(x1), toY(b1) + bandOffset + bandHeight);
    context.lineTo(toX(x0), toY(b0) + bandOffset + bandHeight);
    context.closePath();
    context.fillStyle = segmentColor(segmentKMPerS[segment], params.referenceKMPerS);
    context.fill();
    context.fillStyle = COLORS.ink;
    context.font = `700 ${small}px Arial, Helvetica, sans-serif`;
    const subscript = ['₁', '₂', '₃'][segment];
    context.fillText(
      `K${subscript}/K₀=${(segmentKMPerS[segment] / params.referenceKMPerS).toFixed(2)}`,
      toX(xMid),
      toY(bottomMid) + bandOffset + bandHeight / 2,
    );
    if (segment > 0) {
      const x = x0;
      const bottomY = (projectedLength - x) * Math.tan(alpha);
      context.strokeStyle = 'rgba(43,48,45,.38)';
      context.setLineDash([3 * density, 3 * density]);
      context.beginPath();
      context.moveTo(toX(x), toY(bottomY));
      context.lineTo(toX(x), toY(bottomY + thickness));
      context.stroke();
      context.setLineDash([]);
    }
  }

  // Every confined/unconfined transition is derived from the computed intervals.
  const transitionXs = profile.confinedIntervalsProjectedM
    .flatMap(([start, end]) => [start, end])
    .filter((value) => value > projectedLength * 1e-8 && value < projectedLength * (1 - 1e-8))
    .filter((value, index, values) => index === 0 || Math.abs(value - values[index - 1]) > projectedLength * 1e-8);
  transitionXs.forEach((transitionX, transitionIndex) => {
    const transitionBottom = (projectedLength - transitionX) * Math.tan(alpha);
    context.strokeStyle = PALETTE.paper;
    context.lineWidth = Math.max(0.9, density);
    context.setLineDash([4 * density, 3 * density]);
    context.beginPath();
    context.moveTo(toX(transitionX), toY(transitionBottom - thickness * 0.1));
    context.lineTo(toX(transitionX), toY(transitionBottom + thickness * 1.15));
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = PALETTE.paper;
    context.textAlign = 'left';
    context.fillText(
      transitionXs.length === 1 ? 'D' : `D${transitionIndex + 1}`,
      toX(transitionX) + 5 * density,
      toY(transitionBottom + thickness) - 10 * density,
    );
  });

  // H1 and H3 guides.
  const drawHeadGuide = (x: number, value: number, label: string, align: 'left' | 'right') => {
    context.strokeStyle = PALETTE.direct;
    context.lineWidth = Math.max(0.8, 0.9 * density);
    context.beginPath();
    context.moveTo(toX(x), toY(0));
    context.lineTo(toX(x), toY(value));
    context.stroke();
    context.fillStyle = PALETTE.direct;
    context.font = `600 ${small}px Arial, Helvetica, sans-serif`;
    context.textAlign = align;
    context.fillText(label, toX(x) + (align === 'left' ? 6 : -6) * density, toY(value));
  };
  drawHeadGuide(0, profile.rearHeadM, `H₁=${profile.rearHeadM.toFixed(1)} m`, 'left');
  drawHeadGuide(projectedLength, params.outletHeadM, `H₃=${params.outletHeadM.toFixed(1)} m`, 'right');

  // Base dimension and zone labels.
  context.strokeStyle = COLORS.muted;
  context.lineWidth = Math.max(0.7, 0.8 * density);
  const dimensionY = toY(yMinimum) + 20 * density;
  context.beginPath();
  context.moveTo(toX(0), dimensionY);
  context.lineTo(toX(projectedLength), dimensionY);
  context.moveTo(toX(0), dimensionY - 4 * density);
  context.lineTo(toX(0), dimensionY + 4 * density);
  context.moveTo(toX(projectedLength), dimensionY - 4 * density);
  context.lineTo(toX(projectedLength), dimensionY + 4 * density);
  context.stroke();
  context.fillStyle = COLORS.muted;
  context.textAlign = 'center';
  context.textBaseline = 'top';
  context.fillText(`L=${params.slopeLengthM.toFixed(0)} m  ·  α=${params.alphaDeg.toFixed(1)}°`, xOffset + actualPlotWidth / 2, dimensionY + 5 * density);

  context.restore();
}

export function SlopeSchematic({
  params,
  profile,
  segmentKMPerS = [params.referenceKMPerS, params.referenceKMPerS, params.referenceKMPerS],
  scenarioLabel = '均质 K',
  downloadName = 'dynamic_slope_model',
}: SlopeSchematicProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 980, height: 370 });
  const [verticalExaggeration, setVerticalExaggeration] = useState(1);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const width = Math.max(320, element.clientWidth);
      setSize({
        width,
        height: width < 680 ? Math.max(230, width / 1.55) : Math.max(320, Math.min(430, width / 2.65)),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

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
    renderSlopeModel(
      context,
      size.width,
      size.height,
      params,
      profile,
      segmentKMPerS,
      scenarioLabel,
      verticalExaggeration,
    );
  }, [params, profile, scenarioLabel, segmentKMPerS, size, verticalExaggeration]);

  const exportPng = () => {
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = 4320;
    exportCanvas.height = 1620;
    const context = exportCanvas.getContext('2d');
    if (!context) return;
    renderSlopeModel(
      context,
      exportCanvas.width,
      exportCanvas.height,
      params,
      profile,
      segmentKMPerS,
      scenarioLabel,
      verticalExaggeration,
    );
    exportCanvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, `${downloadName}.png`);
    }, 'image/png');
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] leading-relaxed text-[#737A76]">
          L、M、α 改变几何；q、H₃、K(x) 只改变水头线与承压范围。
        </p>
        <div className="flex items-center gap-1.5">
          <div className="flex rounded-md border border-[#D7DAD6] bg-white p-0.5" aria-label="纵向比例">
            {[1, 2].map((factor) => (
              <button
                key={factor}
                type="button"
                onClick={() => setVerticalExaggeration(factor)}
                className={`rounded px-2 py-1 text-[10px] ${verticalExaggeration === factor ? 'bg-[#E7EEF2] font-semibold text-[#304B5E]' : 'text-[#727975]'}`}
              >
                {factor === 1 ? '真实比例' : '纵向 2×'}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={exportPng} className="shrink-0">
            <Download data-icon="inline-start" />
            下载 PNG
          </Button>
        </div>
      </div>
      <div className="mb-2 grid grid-cols-3 gap-1.5" aria-label="三段材料渗透性">
        {segmentKMPerS.map((value, index) => (
          <div
            key={`${index}-${value}`}
            className="min-w-0 rounded-md border border-[#D8DCD8] bg-white px-2 py-1.5"
            style={{ borderTopColor: segmentColor(value, params.referenceKMPerS), borderTopWidth: 3 }}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="shrink-0 text-[9.5px] font-semibold text-[#3E4541]">第 {index + 1} 段</span>
              <span className="shrink-0 font-mono text-[9px] text-[#66706A]">K{index + 1}/K₀={(value / params.referenceKMPerS).toFixed(2)}</span>
            </div>
            <p className="mt-0.5 text-[9px] font-semibold" style={{ color: segmentColor(value, params.referenceKMPerS) }}>{segmentDescriptor(value, params.referenceKMPerS)}</p>
            <p className="mt-0.5 truncate font-mono text-[9px] text-[#7A817D]">K{index + 1}={formatK(value)} m/s</p>
          </div>
        ))}
      </div>
      <div ref={containerRef} className="min-w-0 overflow-hidden rounded-lg border border-[#DBDEDA] bg-white">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`动态斜坡剖面模型，L ${params.slopeLengthM} 米，M ${params.aquiferThicknessM} 米，倾角 ${params.alphaDeg} 度，${scenarioLabel}`}
          className="block max-w-full"
        />
      </div>
    </div>
  );
}
