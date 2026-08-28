export type BaseParameters = {
  slopeLengthM: number;
  aquiferThicknessM: number;
  alphaDeg: number;
  dischargeM2S: number;
  outletHeadM: number;
  referenceKMPerS: number;
  waterUnitWeightKNM3: number;
  nNodes: number;
};

export type HydraulicMetric = {
  rearHeadM: number;
  confinedLengthM: number;
  confinedFraction: number;
  regime: 'unconfined_only' | 'mixed_confined_unconfined' | 'confined_full_length' | 'invalid';
};

export type ProfileResult = HydraulicMetric & {
  xM: number[];
  normalizedX: number[];
  kMPerS: number[];
  headM: number[];
  bottomM: number[];
  roofM: number[];
  slidingPressureHeadM: number[];
  bottomPressureHeadM: number[];
  maxSlidingPressureHeadM: number;
  maxBottomPressureHeadM: number;
  totalConfinedLengthM: number;
  confinedIntervalsProjectedM: Array<[number, number]>;
};

export type ManuscriptProfile = HydraulicMetric & {
  xM: number[];
  normalizedX: number[];
  headM: number[];
  slidingPressureHeadM: number[];
};

export type SensitivityVariable = 'q' | 'K' | 'M' | 'L';

export type SweepPoint = {
  x: number;
  direct: HydraulicMetric | null;
  manuscript: HydraulicMetric | null;
};

export type KScenario = {
  key: string;
  label: string;
  segmentKMPerS: [number, number, number];
  color: string;
};

export const TABLE2_PRESET: BaseParameters = {
  slopeLengthM: 300,
  aquiferThicknessM: 26,
  alphaDeg: 5,
  dischargeM2S: 1e-5,
  outletHeadM: 5,
  referenceKMPerS: 3.3e-6,
  waterUnitWeightKNM3: 9.81,
  nNodes: 1201,
};

export const LEGACY_PRESET: BaseParameters = {
  ...TABLE2_PRESET,
  alphaDeg: 4,
  referenceKMPerS: 3e-6,
};

export const PALETTE = {
  direct: '#3B5B92',
  paper: '#D49A3A',
  green: '#3F8F7A',
  red: '#C66B4E',
  violet: '#8D70A5',
  neutral: '#74787D',
  dark: '#2B2B2B',
  grid: '#D8DAD8',
  fine: '#5B79A5',
  medium: '#3F8F7A',
  coarse: '#C97B57',
} as const;

export function validateParameters(params: BaseParameters): string[] {
  const errors: string[] = [];
  if (Object.values(params).some((value) => !Number.isFinite(value))) {
    errors.push('所有参数都必须是有限数值');
    return errors;
  }
  if (!(params.slopeLengthM > 0)) errors.push('含水层长度 L 必须大于 0');
  if (!(params.aquiferThicknessM > 0)) errors.push('含水层厚度 M 必须大于 0');
  if (!(params.alphaDeg >= 0 && params.alphaDeg < 89)) errors.push('倾角 α 需在 0–89° 之间');
  if (!(params.dischargeM2S > 0)) errors.push('单宽流量 q 必须大于 0');
  if (!(params.outletHeadM > 0)) errors.push('出口水头 H₃ 必须大于 0');
  if (!(params.referenceKMPerS > 0)) errors.push('渗透系数 K 必须大于 0');
  if (!(params.waterUnitWeightKNM3 > 0)) errors.push('水容重必须大于 0');
  if (!(params.nNodes >= 301) || (params.nNodes - 1) % 3 !== 0) {
    errors.push('网格节点数需不少于 301，且 n−1 可被 3 整除');
  }
  return errors;
}

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function linspace(start: number, end: number, count: number): number[] {
  if (count <= 1) return [start];
  const step = (end - start) / (count - 1);
  return Array.from({ length: count }, (_, index) => start + index * step);
}

function bottomElevation(xM: number, projectedLengthM: number, alphaRad: number): number {
  return (projectedLengthM - xM) * Math.tan(alphaRad);
}

function conductivityAt(
  xM: number,
  projectedLengthM: number,
  segments: readonly number[],
): number {
  const fraction = Math.min(Math.max(xM / projectedLengthM, 0), 1 - 1e-14);
  const index = Math.min(Math.floor(fraction * segments.length), segments.length - 1);
  return segments[index];
}

function headDerivative(
  xM: number,
  headM: number,
  params: BaseParameters,
  projectedLengthM: number,
  alphaRad: number,
  segments: readonly number[],
  overrideK?: number,
): number {
  const k = overrideK ?? conductivityAt(xM, projectedLengthM, segments);
  const saturatedThicknessM = headM - bottomElevation(xM, projectedLengthM, alphaRad);
  if (!(saturatedThicknessM > 0)) {
    throw new Error('当前参数导致含水层出现非物理干涸状态');
  }
  const flowThicknessM = Math.min(params.aquiferThicknessM, saturatedThicknessM);
  return -params.dischargeM2S / (k * flowThicknessM * Math.cos(alphaRad));
}

function interpolateZero(x0: number, y0: number, x1: number, y1: number): number {
  if (y1 === y0) return 0.5 * (x0 + x1);
  return x0 - (y0 * (x1 - x0)) / (y1 - y0);
}

function confinedIntervals(xM: number[], excessHeadM: number[]): Array<[number, number]> {
  const intervals: Array<[number, number]> = [];
  let inside = excessHeadM[0] >= 0;
  let start: number | null = inside ? xM[0] : null;
  for (let index = 0; index < xM.length - 1; index += 1) {
    const leftInside = excessHeadM[index] >= 0;
    const rightInside = excessHeadM[index + 1] >= 0;
    if (leftInside === rightInside) continue;
    const crossing = interpolateZero(
      xM[index],
      excessHeadM[index],
      xM[index + 1],
      excessHeadM[index + 1],
    );
    if (leftInside) {
      intervals.push([start ?? xM[index], crossing]);
      start = null;
      inside = false;
    } else {
      start = crossing;
      inside = true;
    }
  }
  if (inside && start !== null) intervals.push([start, xM[xM.length - 1]]);
  return intervals;
}

export function integrateProfile(
  params: BaseParameters,
  segmentKMPerS: readonly number[] = [
    params.referenceKMPerS,
    params.referenceKMPerS,
    params.referenceKMPerS,
  ],
): ProfileResult {
  const errors = validateParameters(params);
  if (errors.length) throw new Error(errors[0]);
  if (segmentKMPerS.length !== 3 || segmentKMPerS.some((value) => !(value > 0))) {
    throw new Error('K(x) 需由 3 个正的分段渗透系数组成');
  }

  const alphaRad = radians(params.alphaDeg);
  const cosAlpha = Math.cos(alphaRad);
  const projectedLengthM = params.slopeLengthM * cosAlpha;
  const xM = linspace(0, projectedLengthM, params.nNodes);
  const dx = xM[1] - xM[0];
  const stepsPerSegment = (params.nNodes - 1) / segmentKMPerS.length;
  const headM = Array.from({ length: params.nNodes }, () => 0);
  headM[params.nNodes - 1] = params.outletHeadM;

  for (let index = params.nNodes - 1; index > 0; index -= 1) {
    const x0 = xM[index];
    const y0 = headM[index];
    const step = -dx;
    const intervalIndex = Math.min(
      Math.floor((index - 1) / stepsPerSegment),
      segmentKMPerS.length - 1,
    );
    const intervalK = segmentKMPerS[intervalIndex];
    const derivative = (x: number, y: number) =>
      headDerivative(x, y, params, projectedLengthM, alphaRad, segmentKMPerS, intervalK);
    const k1 = derivative(x0, y0);
    const k2 = derivative(x0 + 0.5 * step, y0 + 0.5 * step * k1);
    const k3 = derivative(x0 + 0.5 * step, y0 + 0.5 * step * k2);
    const k4 = derivative(x0 + step, y0 + step * k3);
    headM[index - 1] = y0 + (step * (k1 + 2 * k2 + 2 * k3 + k4)) / 6;
  }

  const bottomM = xM.map((x) => bottomElevation(x, projectedLengthM, alphaRad));
  const roofM = bottomM.map((value) => value + params.aquiferThicknessM);
  const excess = headM.map((value, index) => value - roofM[index]);
  const slidingPressureHeadM = excess.map((value) => Math.max(value, 0));
  const bottomPressureHeadM = headM.map((value, index) => Math.max(value - bottomM[index], 0));
  const intervals = confinedIntervals(xM, excess);
  const rearLengthM =
    intervals.length && Math.abs(intervals[0][0]) < 1e-8
      ? (intervals[0][1] - intervals[0][0]) / cosAlpha
      : 0;
  const totalLengthM = intervals.reduce((sum, [start, end]) => sum + (end - start) / cosAlpha, 0);
  const maxSliding = Math.max(...slidingPressureHeadM);
  const maxBottom = Math.max(...bottomPressureHeadM);
  return {
    xM,
    normalizedX: xM.map((value) => value / projectedLengthM),
    kMPerS: xM.map((value) => conductivityAt(value, projectedLengthM, segmentKMPerS)),
    headM,
    bottomM,
    roofM,
    slidingPressureHeadM,
    bottomPressureHeadM,
    maxSlidingPressureHeadM: maxSliding,
    maxBottomPressureHeadM: maxBottom,
    rearHeadM: headM[0],
    confinedLengthM: rearLengthM,
    confinedFraction: rearLengthM / params.slopeLengthM,
    regime: classifyRegime(totalLengthM, params.slopeLengthM),
    totalConfinedLengthM: totalLengthM,
    confinedIntervalsProjectedM: intervals,
  };
}

function classifyRegime(
  confinedLengthM: number,
  slopeLengthM: number,
): HydraulicMetric['regime'] {
  const tolerance = Math.max(1e-7, slopeLengthM * 1e-7);
  if (confinedLengthM <= tolerance) return 'unconfined_only';
  if (confinedLengthM >= slopeLengthM - tolerance) return 'confined_full_length';
  return 'mixed_confined_unconfined';
}

export function directMetric(params: BaseParameters, kMPerS = params.referenceKMPerS): HydraulicMetric {
  const result = integrateProfile(params, [kMPerS, kMPerS, kMPerS]);
  return {
    rearHeadM: result.rearHeadM,
    confinedLengthM: result.confinedLengthM,
    confinedFraction: result.confinedFraction,
    regime: result.regime,
  };
}

export function manuscriptMetric(
  params: BaseParameters,
  kMPerS = params.referenceKMPerS,
): HydraulicMetric {
  if (!(kMPerS > 0)) throw new Error('K 必须大于 0');
  const alphaRad = radians(params.alphaDeg);
  const sinAlpha = Math.sin(alphaRad);
  const lengthM = params.slopeLengthM;
  const thicknessM = params.aquiferThicknessM;
  const outletHeadM = params.outletHeadM;
  const q = params.dischargeM2S;
  const rearBottomM = lengthM * sinAlpha;

  const fullyConfinedRearHeadM = outletHeadM + (q * lengthM) / (kMPerS * thicknessM);
  const fullyConfinedRearThicknessM = fullyConfinedRearHeadM - rearBottomM;
  if (outletHeadM >= thicknessM && fullyConfinedRearThicknessM >= thicknessM) {
    const rearHeadM = fullyConfinedRearHeadM;
    return {
      rearHeadM,
      confinedLengthM: lengthM,
      confinedFraction: 1,
      regime: 'confined_full_length',
    };
  }

  const discriminant =
    (rearBottomM - 2 * outletHeadM) ** 2 + (8 * q * lengthM) / kMPerS;
  const rearSaturatedThicknessM = 0.5 * (-rearBottomM + Math.sqrt(Math.max(discriminant, 0)));
  const unconfinedRearHeadM = rearBottomM + rearSaturatedThicknessM;
  if (rearSaturatedThicknessM <= thicknessM) {
    return {
      rearHeadM: unconfinedRearHeadM,
      confinedLengthM: 0,
      confinedFraction: 0,
      regime: 'unconfined_only',
    };
  }

  const denominator = 2 * q - kMPerS * sinAlpha * (thicknessM + outletHeadM);
  if (!(denominator > 0)) {
    return {
      rearHeadM: Number.NaN,
      confinedLengthM: Number.NaN,
      confinedFraction: Number.NaN,
      regime: 'invalid',
    };
  }
  const confinedLengthM = Math.min(
    Math.max(lengthM - (kMPerS * (thicknessM ** 2 - outletHeadM ** 2)) / denominator, 0),
    lengthM,
  );
  const rearHeadM =
    thicknessM +
    rearBottomM +
    confinedLengthM * (q / (kMPerS * thicknessM) - sinAlpha);
  return {
    rearHeadM,
    confinedLengthM,
    confinedFraction: confinedLengthM / lengthM,
    regime: classifyRegime(confinedLengthM, lengthM),
  };
}

export function manuscriptProfile(
  params: BaseParameters,
  kMPerS = params.referenceKMPerS,
): ManuscriptProfile {
  const metric = manuscriptMetric(params, kMPerS);
  if (metric.regime === 'invalid' || !Number.isFinite(metric.rearHeadM)) {
    throw new Error('当前参数超出手稿平均厚度公式的适用分支');
  }
  const alphaRad = radians(params.alphaDeg);
  const cosAlpha = Math.cos(alphaRad);
  const sinAlpha = Math.sin(alphaRad);
  const projectedLengthM = params.slopeLengthM * cosAlpha;
  const xM = linspace(0, projectedLengthM, params.nNodes);
  const slopeDistanceM = xM.map((x) => x / cosAlpha);
  const transitionHeadM =
    params.aquiferThicknessM +
    (params.slopeLengthM - metric.confinedLengthM) * sinAlpha;
  const headM = slopeDistanceM.map((distance) => {
    if (metric.regime === 'confined_full_length') {
      return metric.rearHeadM - (params.dischargeM2S * distance) / (kMPerS * params.aquiferThicknessM);
    }
    if (metric.regime === 'unconfined_only' || metric.confinedLengthM <= 0) {
      return metric.rearHeadM +
        ((params.outletHeadM - metric.rearHeadM) * distance) / params.slopeLengthM;
    }
    if (distance <= metric.confinedLengthM) {
      return metric.rearHeadM -
        (params.dischargeM2S * distance) / (kMPerS * params.aquiferThicknessM);
    }
    const remaining = params.slopeLengthM - metric.confinedLengthM;
    return transitionHeadM +
      ((params.outletHeadM - transitionHeadM) * (distance - metric.confinedLengthM)) / remaining;
  });
  const bottomM = xM.map((x) => bottomElevation(x, projectedLengthM, alphaRad));
  const slidingPressureHeadM = headM.map((value, index) =>
    Math.max(value - bottomM[index] - params.aquiferThicknessM, 0),
  );
  return {
    ...metric,
    xM,
    normalizedX: xM.map((value) => value / projectedLengthM),
    headM,
    slidingPressureHeadM,
  };
}

function safeMetric(compute: () => HydraulicMetric): HydraulicMetric | null {
  try {
    const metric = compute();
    return Number.isFinite(metric.rearHeadM) ? metric : null;
  } catch {
    return null;
  }
}

export function sensitivitySweep(
  base: BaseParameters,
  variable: SensitivityVariable,
  minimum: number,
  maximum: number,
  points: number,
): SweepPoint[] {
  if (
    !Number.isFinite(minimum) ||
    !Number.isFinite(maximum) ||
    !Number.isFinite(points) ||
    !(minimum > 0) ||
    !(maximum > minimum) ||
    points < 2 ||
    points > 401
  ) return [];
  return linspace(minimum, maximum, Math.round(points)).map((value) => {
    let params = base;
    let kValue = base.referenceKMPerS;
    if (variable === 'q') params = { ...base, dischargeM2S: value };
    if (variable === 'K') kValue = value;
    if (variable === 'M') params = { ...base, aquiferThicknessM: value };
    if (variable === 'L') params = { ...base, slopeLengthM: value };
    return {
      x: value,
      direct: safeMetric(() => directMetric(params, kValue)),
      manuscript: safeMetric(() => manuscriptMetric(params, kValue)),
    };
  });
}

export function combinedSweep(
  base: BaseParameters,
  ratiosM: number[],
  thicknessesM: number[],
): Array<{ ratioM: number; thicknessM: number; direct: HydraulicMetric | null; manuscript: HydraulicMetric | null }> {
  if (
    ratiosM.length > 401 ||
    thicknessesM.length > 20 ||
    ratiosM.some((value) => !Number.isFinite(value) || value <= 0) ||
    thicknessesM.some((value) => !Number.isFinite(value) || value <= 0)
  ) return [];
  const records: Array<{
    ratioM: number;
    thicknessM: number;
    direct: HydraulicMetric | null;
    manuscript: HydraulicMetric | null;
  }> = [];
  for (const thicknessM of thicknessesM) {
    for (const ratioM of ratiosM) {
      const params = {
        ...base,
        aquiferThicknessM: thicknessM,
        dischargeM2S: ratioM * base.referenceKMPerS,
      };
      records.push({
        ratioM,
        thicknessM,
        direct: safeMetric(() => directMetric(params, base.referenceKMPerS)),
        manuscript: safeMetric(() => manuscriptMetric(params, base.referenceKMPerS)),
      });
    }
  }
  return records;
}

export function buildKScenarios(
  k0: number,
  fineRatio: number,
  mediumRatio: number,
  coarseRatio: number,
): KScenario[] {
  if (
    [k0, fineRatio, mediumRatio, coarseRatio].some(
      (value) => !Number.isFinite(value) || value <= 0,
    )
  ) {
    throw new Error('K₀ 与各分段 K 比值必须是有限正数');
  }
  const f = fineRatio * k0;
  const m = mediumRatio * k0;
  const c = coarseRatio * k0;
  return [
    { key: 'MMM', label: '中–中–中', segmentKMPerS: [m, m, m], color: PALETTE.neutral },
    { key: 'FMM', label: '细–中–中', segmentKMPerS: [f, m, m], color: PALETTE.direct },
    { key: 'MFM', label: '中–细–中', segmentKMPerS: [m, f, m], color: PALETTE.paper },
    { key: 'MMF', label: '中–中–细', segmentKMPerS: [m, m, f], color: PALETTE.green },
    { key: 'FMC', label: '细–中–粗', segmentKMPerS: [f, m, c], color: PALETTE.violet },
    { key: 'CMF', label: '粗–中–细', segmentKMPerS: [c, m, f], color: PALETTE.red },
    { key: 'FFF', label: '细–细–细', segmentKMPerS: [f, f, f], color: PALETTE.dark },
  ];
}

export function harmonicMean(values: readonly number[]): number {
  if (!values.length || values.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error('调和平均仅接受有限正数');
  }
  return values.length / values.reduce((sum, value) => sum + 1 / value, 0);
}

export function formatRegime(regime: HydraulicMetric['regime']): string {
  if (regime === 'confined_full_length') return '全长承压';
  if (regime === 'unconfined_only') return '全长潜水';
  if (regime === 'mixed_confined_unconfined') return '承压–潜水混合';
  return '参数超出公式适用范围';
}
