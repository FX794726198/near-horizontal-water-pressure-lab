'use client';

import {
  Activity,
  AlertTriangle,
  BookOpenText,
  Boxes,
  RotateCcw,
  SlidersHorizontal,
  Waves,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { ScientificFigure, type PlotPanel, type PlotSeries } from '@/components/scientific-canvas';
import { SlopeSchematic } from '@/components/slope-schematic';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  LEGACY_PRESET,
  PALETTE,
  TABLE2_PRESET,
  buildKScenarios,
  combinedSweep,
  formatRegime,
  integrateProfile,
  manuscriptMetric,
  manuscriptProfile,
  sensitivitySweep,
  validateParameters,
  type BaseParameters,
  type HydraulicMetric,
  type KScenario,
  type ProfileResult,
  type SensitivityVariable,
} from '@/lib/hydraulic-model';

type ParameterKey = keyof Pick<
  BaseParameters,
  | 'slopeLengthM'
  | 'aquiferThicknessM'
  | 'alphaDeg'
  | 'dischargeM2S'
  | 'outletHeadM'
  | 'referenceKMPerS'
>;

const MODULES = [
  { id: 'baseline', label: '基准剖面' },
  { id: 'sensitivity', label: '单参数敏感性' },
  { id: 'combined', label: 'q/K–M' },
  { id: 'kx', label: '空间 K(x)' },
  { id: 'manuscript', label: '手稿复现' },
] as const;

type ModuleId = (typeof MODULES)[number]['id'];

type SensitivitySetting = {
  minimum: number;
  maximum: number;
  points: number;
};

const DEFAULT_SENSITIVITY: Record<SensitivityVariable, SensitivitySetting> = {
  q: { minimum: 0.7, maximum: 3, points: 24 },
  K: { minimum: 0.5, maximum: 4.5, points: 21 },
  M: { minimum: 5, maximum: 34, points: 30 },
  L: { minimum: 50, maximum: 600, points: 56 },
};

const SENSITIVITY_META: Record<
  SensitivityVariable,
  { label: string; xLabel: string; unit: string; scale: number }
> = {
  q: { label: '单宽流量 q', xLabel: 'q (×10⁻⁵ m²/s)', unit: '×10⁻⁵ m²/s', scale: 1e-5 },
  K: { label: '渗透系数 K', xLabel: 'K (×10⁻⁶ m/s)', unit: '×10⁻⁶ m/s', scale: 1e-6 },
  M: { label: '含水层厚度 M', xLabel: 'M (m)', unit: 'm', scale: 1 },
  L: { label: '含水层长度 L', xLabel: 'L (m)', unit: 'm', scale: 1 },
};

const THICKNESS_COLORS = ['#3B5B92', '#D49A3A', '#3F8F7A', '#C66B4E', '#8D70A5'];
const MARKERS: Array<NonNullable<PlotSeries['marker']>> = ['circle', 'square', 'triangle'];

type BaseCalculation = {
  direct?: ProfileResult;
  paperMetric?: HydraulicMetric;
  paperProfile?: ReturnType<typeof manuscriptProfile>;
  error?: string;
  paperError?: string;
};

function linspace(start: number, end: number, count: number): number[] {
  const safeCount = Math.max(2, Math.min(401, Math.round(count)));
  return Array.from(
    { length: safeCount },
    (_, index) => start + ((end - start) * index) / (safeCount - 1),
  );
}

function NumberField({
  id,
  label,
  value,
  unit,
  step,
  scale = 1,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  unit: string;
  step: number;
  scale?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-end justify-between gap-3">
        <Label htmlFor={id} className="text-[12px] font-semibold text-[#343936]">
          {label}
        </Label>
        <span className="text-[10px] text-[#777D79]">{unit}</span>
      </div>
      <Input
        id={id}
        type="number"
        value={Number.isFinite(value) ? Number((value / scale).toPrecision(12)) : ''}
        step={step}
        onChange={(event) => onChange(Number(event.target.value) * scale)}
        className="h-9 rounded-md border-[#D7DAD6] bg-white font-mono text-[12px] shadow-none focus-visible:ring-[#607D8B]/20"
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  unit,
  accent,
}: {
  label: string;
  value: string;
  unit: string;
  accent: string;
}) {
  return (
    <Card className="gap-2 rounded-lg border-0 bg-white py-3 shadow-[0_1px_0_rgba(32,38,35,.06)] ring-1 ring-[#DDE0DC]">
      <CardContent className="px-3">
        <div className="mb-2 h-0.5 w-7 rounded-full" style={{ backgroundColor: accent }} />
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#777D79]">{label}</p>
        <p className="mt-1 flex items-baseline gap-1.5 font-mono text-[20px] font-semibold tabular-nums text-[#252A27]">
          {value}
          <span className="font-sans text-[10px] font-medium text-[#777D79]">{unit}</span>
        </p>
      </CardContent>
    </Card>
  );
}

function FigureCard({
  title,
  description,
  children,
  status,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  status?: React.ReactNode;
}) {
  return (
    <Card className="gap-0 rounded-xl border-0 bg-[#F8F9F7] py-0 shadow-none ring-1 ring-[#D9DDD8]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DDE0DC] px-4 py-3">
        <div>
          <h2 className="text-[13px] font-semibold">{title}</h2>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-[#747B77]">{description}</p>
        </div>
        {status}
      </div>
      <CardContent className="px-3 pb-3 pt-2">{children}</CardContent>
    </Card>
  );
}

function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-[#E2BEB4] bg-[#FFF7F4] p-5 text-[12px] text-[#8E4E3E]">
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4" />
        当前参数无法计算
      </div>
      <p className="mt-1.5 leading-relaxed">{message}</p>
    </div>
  );
}

function metricCsvRows(
  moduleId: string,
  variableName: string,
  variableValue: number,
  variableUnit: string,
  model: string,
  metric: HydraulicMetric | null,
  parameterSet: string,
) {
  return [
    moduleId,
    'live_calculation',
    parameterSet,
    variableName,
    variableValue,
    variableUnit,
    model,
    metric?.rearHeadM ?? '',
    metric?.confinedLengthM ?? '',
    metric?.confinedFraction ?? '',
    metric?.regime ?? 'invalid',
  ].join(',');
}

function currentValue(params: BaseParameters, variable: SensitivityVariable): number {
  if (variable === 'q') return params.dischargeM2S;
  if (variable === 'K') return params.referenceKMPerS;
  if (variable === 'M') return params.aquiferThicknessM;
  return params.slopeLengthM;
}

export function HydraulicWorkbench() {
  const [params, setParams] = useState<BaseParameters>(TABLE2_PRESET);
  const [preset, setPreset] = useState<'table2' | 'legacy' | 'custom'>('table2');
  const [activeModule, setActiveModule] = useState<ModuleId>('baseline');
  const [sensitivityVariable, setSensitivityVariable] = useState<SensitivityVariable>('K');
  const [sensitivitySettings, setSensitivitySettings] =
    useState<Record<SensitivityVariable, SensitivitySetting>>(DEFAULT_SENSITIVITY);
  const [ratioMinimum, setRatioMinimum] = useState(2);
  const [ratioMaximum, setRatioMaximum] = useState(25);
  const [ratioPoints, setRatioPoints] = useState(47);
  const [thicknesses, setThicknesses] = useState([10, 15, 20, 25, 30]);
  const [combinedModel, setCombinedModel] = useState<'direct' | 'manuscript'>('direct');
  const [kRatios, setKRatios] = useState({ fine: 0.5, medium: 1, coarse: 2 });
  const [selectedScenarios, setSelectedScenarios] = useState(['MMM', 'FMC']);
  const [slopeScenarioKey, setSlopeScenarioKey] = useState('FMC');

  const errors = useMemo(() => validateParameters(params), [params]);
  const baseCalculation = useMemo<BaseCalculation>(() => {
    if (errors.length) return { error: errors[0] };
    let direct: ProfileResult;
    try {
      direct = integrateProfile(params);
    } catch (error) {
      return { error: error instanceof Error ? error.message : '直接 ODE 计算失败' };
    }
    try {
      const paperMetric = manuscriptMetric(params);
      const paperReconstruction = manuscriptProfile(params);
      return { direct, paperMetric, paperProfile: paperReconstruction };
    } catch (error) {
      return {
        direct,
        paperError: error instanceof Error ? error.message : '手稿近似计算失败',
      };
    }
  }, [errors, params]);

  const setParameter = (key: ParameterKey, value: number) => {
    setPreset('custom');
    setParams((current) => ({ ...current, [key]: value }));
  };

  const applyPreset = (next: 'table2' | 'legacy') => {
    setPreset(next);
    setParams(next === 'table2' ? TABLE2_PRESET : LEGACY_PRESET);
  };

  const resetAll = () => {
    applyPreset('table2');
    setSensitivityVariable('K');
    setSensitivitySettings(DEFAULT_SENSITIVITY);
    setRatioMinimum(2);
    setRatioMaximum(25);
    setRatioPoints(47);
    setThicknesses([10, 15, 20, 25, 30]);
    setCombinedModel('direct');
    setKRatios({ fine: 0.5, medium: 1, coarse: 2 });
    setSelectedScenarios(['MMM', 'FMC']);
    setSlopeScenarioKey('FMC');
  };

  const sensitivityFigure = useMemo(() => {
    if (activeModule !== 'sensitivity' || !baseCalculation.direct) return null;
    const setting = sensitivitySettings[sensitivityVariable];
    const meta = SENSITIVITY_META[sensitivityVariable];
    if (!(setting.minimum > 0) || !(setting.maximum > setting.minimum)) {
      return { error: '扫描范围必须满足最小值 > 0 且最小值 < 最大值。' };
    }
    if (!(setting.points >= 2 && setting.points <= 401)) {
      return { error: '采样点数需在 2–401 之间。' };
    }
    const records = sensitivitySweep(
      params,
      sensitivityVariable,
      setting.minimum * meta.scale,
      setting.maximum * meta.scale,
      setting.points,
    );
    if (!records.length) return { error: '当前扫描设置未产生有效结果。' };
    const directH = records
      .filter((item) => item.direct)
      .map((item) => ({ x: item.x / meta.scale, y: item.direct!.rearHeadM }));
    const paperH = records
      .filter((item) => item.manuscript)
      .map((item) => ({ x: item.x / meta.scale, y: item.manuscript!.rearHeadM }));
    const directL = records
      .filter((item) => item.direct)
      .map((item) => ({ x: item.x / meta.scale, y: item.direct!.confinedLengthM }));
    const paperL = records
      .filter((item) => item.manuscript)
      .map((item) => ({ x: item.x / meta.scale, y: item.manuscript!.confinedLengthM }));
    const reference = currentValue(params, sensitivityVariable) / meta.scale;
    const panels: PlotPanel[] = [
      {
        label: '(a)',
        xLabel: meta.xLabel,
        yLabel: '后缘总水头 H₁ (m)',
        series: [
          { label: '直接 ODE', color: PALETTE.direct, points: directH, marker: 'circle' },
          { label: '手稿近似', color: PALETTE.paper, points: paperH, dash: [6, 4], marker: 'square' },
        ],
        referenceLines: [{ axis: 'x', value: reference, color: PALETTE.neutral }],
      },
      {
        label: '(b)',
        xLabel: meta.xLabel,
        yLabel: '后缘承压长度 L₁ (m)',
        series: [
          { label: '直接 ODE', color: PALETTE.direct, points: directL, marker: 'circle' },
          { label: '手稿近似', color: PALETTE.paper, points: paperL, dash: [6, 4], marker: 'square' },
        ],
        referenceLines: [{ axis: 'x', value: reference, color: PALETTE.neutral }],
      },
    ];
    const header = 'module_id,source_class,parameter_set_id,variable_name,variable_value,variable_unit,model,rear_head_m,confined_length_m,confined_fraction,regime';
    const rows = records.flatMap((record) => [
      metricCsvRows('single_parameter', sensitivityVariable, record.x, meta.unit, 'direct_ode', record.direct, 'table2_current'),
      metricCsvRows('single_parameter', sensitivityVariable, record.x, meta.unit, 'manuscript_mean_thickness', record.manuscript, 'table2_current'),
    ]);
    return { panels, csvText: [header, ...rows].join('\n') };
  }, [activeModule, baseCalculation.direct, params, sensitivitySettings, sensitivityVariable]);

  const combinedFigure = useMemo(() => {
    if (activeModule !== 'combined' || !baseCalculation.direct) return null;
    if (!(ratioMinimum > 0) || !(ratioMaximum > ratioMinimum)) {
      return { error: 'q/K 范围必须满足最小值 > 0 且最小值 < 最大值。' };
    }
    if (!(ratioPoints >= 2 && ratioPoints <= 401)) return { error: '采样点数需在 2–401 之间。' };
    if (!thicknesses.length) return { error: '至少选择一个含水层厚度。' };
    const ratios = linspace(ratioMinimum, ratioMaximum, ratioPoints);
    const records = combinedSweep(params, ratios, thicknesses);
    const metricKey = combinedModel;
    const headSeries: PlotSeries[] = thicknesses.map((thickness, index) => ({
      label: `M=${thickness} m`,
      color: THICKNESS_COLORS[index % THICKNESS_COLORS.length],
      marker: MARKERS[index % MARKERS.length],
      dash: index >= 3 ? [6, 3] : undefined,
      points: records
        .filter((record) => record.thicknessM === thickness && record[metricKey])
        .map((record) => ({ x: record.ratioM, y: record[metricKey]!.rearHeadM })),
    }));
    const lengthSeries: PlotSeries[] = thicknesses.map((thickness, index) => ({
      label: `M=${thickness} m`,
      color: THICKNESS_COLORS[index % THICKNESS_COLORS.length],
      marker: MARKERS[index % MARKERS.length],
      dash: index >= 3 ? [6, 3] : undefined,
      points: records
        .filter((record) => record.thicknessM === thickness && record[metricKey])
        .map((record) => ({ x: record.ratioM, y: record[metricKey]!.confinedLengthM })),
    }));
    const panels: PlotPanel[] = [
      { label: '(a)', xLabel: 'q/K (m)', yLabel: '后缘总水头 H₁ (m)', series: headSeries },
      { label: '(b)', xLabel: 'q/K (m)', yLabel: '后缘承压长度 L₁ (m)', series: lengthSeries },
    ];
    const header = 'module_id,source_class,parameter_set_id,q_over_k_m,aquifer_thickness_m,model,rear_head_m,confined_length_m,confined_fraction,regime';
    const rows = records.map((record) => {
      const metric = record[metricKey];
      return [
        'q_over_k_m',
        'live_calculation',
        'table2_current',
        record.ratioM,
        record.thicknessM,
        combinedModel === 'direct' ? 'direct_ode' : 'manuscript_mean_thickness',
        metric?.rearHeadM ?? '',
        metric?.confinedLengthM ?? '',
        metric?.confinedFraction ?? '',
        metric?.regime ?? 'invalid',
      ].join(',');
    });
    return { panels, csvText: [header, ...rows].join('\n') };
  }, [activeModule, baseCalculation.direct, combinedModel, params, ratioMaximum, ratioMinimum, ratioPoints, thicknesses]);

  const kScenarios = useMemo<KScenario[]>(() => {
    try {
      return buildKScenarios(
        params.referenceKMPerS,
        kRatios.fine,
        kRatios.medium,
        kRatios.coarse,
      );
    } catch {
      return [];
    }
  }, [kRatios, params.referenceKMPerS]);

  const kProfiles = useMemo(() => {
    if (activeModule !== 'kx' || !baseCalculation.direct) return [];
    return kScenarios
      .filter((scenario) => selectedScenarios.includes(scenario.key))
      .map((scenario) => {
        try {
          return { scenario, profile: integrateProfile(params, scenario.segmentKMPerS) };
        } catch (error) {
          return { scenario, error: error instanceof Error ? error.message : '计算失败' };
        }
      });
  }, [activeModule, baseCalculation.direct, kScenarios, params, selectedScenarios]);

  const kxFigure = useMemo(() => {
    if (activeModule !== 'kx' || !baseCalculation.direct) return null;
    if (!kScenarios.length) return { error: 'K₀ 与细/中/粗比例必须为有限正数。' };
    const valid = kProfiles.filter((item): item is { scenario: KScenario; profile: ProfileResult } => 'profile' in item);
    if (!valid.length) return { error: '当前 K(x) 方案均无法计算。' };
    const categories = valid.map((item, index) => ({ value: index, label: item.scenario.key }));
    const panels: PlotPanel[] = [
      {
        label: '(a)',
        xLabel: '归一化投影距离  x/S',
        yLabel: 'K(x)/K₀',
        xDomain: [0, 1],
        series: valid.map(({ scenario, profile }) => ({
          label: scenario.key,
          color: scenario.color,
          step: true,
          points: profile.normalizedX.map((x, index) => ({
            x,
            y: profile.kMPerS[index] / params.referenceKMPerS,
          })),
        })),
      },
      {
        label: '(b)',
        xLabel: '归一化投影距离  x/S',
        yLabel: '滑面孔隙水压力 (kPa)',
        xDomain: [0, 1],
        series: valid.map(({ scenario, profile }, index) => ({
          label: scenario.key,
          color: scenario.color,
          dash: index >= 3 ? [6, 3] : undefined,
          points: profile.normalizedX.map((x, pointIndex) => ({
            x,
            y: profile.slidingPressureHeadM[pointIndex] * params.waterUnitWeightKNM3,
          })),
        })),
      },
      {
        label: '(c)',
        xLabel: 'K(x) 方案',
        yLabel: '后缘总水头 H₁ (m)',
        xDomain: [-0.35, valid.length - 0.65],
        xTicks: categories,
        series: [
          {
            label: 'H₁',
            color: PALETTE.direct,
            marker: 'square',
            points: valid.map(({ profile }, index) => ({ x: index, y: profile.rearHeadM })),
          },
        ],
      },
      {
        label: '(d)',
        xLabel: 'K(x) 方案',
        yLabel: '后缘承压长度比 L₁/L (%)',
        xDomain: [-0.35, valid.length - 0.65],
        yDomain: [0, 105],
        xTicks: categories,
        series: [
          {
            label: 'L₁/L',
            color: PALETTE.green,
            marker: 'circle',
            points: valid.map(({ profile }, index) => ({ x: index, y: profile.confinedFraction * 100 })),
          },
        ],
      },
    ];
    const header = 'module_id,source_class,scenario,x_over_S,x_projected_m,k_m_s,head_m,sliding_pressure_head_m,sliding_pressure_kpa,rear_head_m,rear_confined_length_m,total_confined_length_m,regime';
    const rows = valid.flatMap(({ scenario, profile }) =>
      profile.normalizedX.map((x, index) => [
        'spatial_k',
        'live_calculation',
        scenario.key,
        x,
        profile.xM[index],
        profile.kMPerS[index],
        profile.headM[index],
        profile.slidingPressureHeadM[index],
        profile.slidingPressureHeadM[index] * params.waterUnitWeightKNM3,
        profile.rearHeadM,
        profile.confinedLengthM,
        profile.totalConfinedLengthM,
        profile.regime,
      ].join(',')),
    );
    return { panels, csvText: [header, ...rows].join('\n') };
  }, [activeModule, baseCalculation.direct, kProfiles, kScenarios.length, params.referenceKMPerS, params.waterUnitWeightKNM3]);

  const manuscriptReproduction = useMemo(() => {
    if (activeModule !== 'manuscript' || !baseCalculation.direct) return null;
    const variables: SensitivityVariable[] = ['q', 'K', 'M'];
    const panels: PlotPanel[] = [];
    const csvRows: string[] = [];
    let panelIndex = 0;
    const labels = ['(a)', '(b)', '(c)', '(d)', '(e)', '(f)'];
    variables.forEach((variable) => {
      const setting = DEFAULT_SENSITIVITY[variable];
      const meta = SENSITIVITY_META[variable];
      const minimum = setting.minimum * meta.scale;
      const maximum = setting.maximum * meta.scale;
      const legacy = sensitivitySweep(LEGACY_PRESET, variable, minimum, maximum, setting.points);
      const current = sensitivitySweep(params, variable, minimum, maximum, setting.points);
      const seriesFor = (metric: 'rearHeadM' | 'confinedLengthM'): PlotSeries[] => [
        {
          label: '旧图参数·手稿近似',
          color: PALETTE.neutral,
          dash: [2, 3],
          marker: 'circle',
          points: legacy
            .filter((item) => item.manuscript)
            .map((item) => ({ x: item.x / meta.scale, y: item.manuscript![metric] })),
        },
        {
          label: '当前参数·直接 ODE',
          color: PALETTE.direct,
          marker: 'square',
          points: current
            .filter((item) => item.direct)
            .map((item) => ({ x: item.x / meta.scale, y: item.direct![metric] })),
        },
        {
          label: '当前参数·手稿近似',
          color: PALETTE.paper,
          dash: [6, 4],
          marker: 'triangle',
          points: current
            .filter((item) => item.manuscript)
            .map((item) => ({ x: item.x / meta.scale, y: item.manuscript![metric] })),
        },
      ];
      panels.push({
        label: labels[panelIndex++],
        xLabel: meta.xLabel,
        yLabel: '后缘总水头 H₁ (m)',
        series: seriesFor('rearHeadM'),
      });
      panels.push({
        label: labels[panelIndex++],
        xLabel: meta.xLabel,
        yLabel: '后缘承压长度 L₁ (m)',
        series: seriesFor('confinedLengthM'),
      });
      legacy.forEach((record) => {
        csvRows.push(metricCsvRows('manuscript_reproduction', variable, record.x, meta.unit, 'manuscript_mean_thickness', record.manuscript, 'legacy_inferred'));
      });
      current.forEach((record) => {
        csvRows.push(metricCsvRows('manuscript_reproduction', variable, record.x, meta.unit, 'direct_ode', record.direct, 'table2_current'));
        csvRows.push(metricCsvRows('manuscript_reproduction', variable, record.x, meta.unit, 'manuscript_mean_thickness', record.manuscript, 'table2_current'));
      });
    });
    const header = 'module_id,source_class,parameter_set_id,variable_name,variable_value,variable_unit,model,rear_head_m,confined_length_m,confined_fraction,regime';
    return { panels, csvText: [header, ...csvRows].join('\n') };
  }, [activeModule, baseCalculation.direct, params]);

  const reportedRegressionFigure = useMemo(() => {
    if (activeModule !== 'manuscript') return null;
    type RegressionItem = { label: string; intercept: number; slope: number; max: number; color: string };
    const flow: RegressionItem[] = [
      { label: 'Q=100', intercept: 20.357, slope: -0.087, max: 180, color: PALETTE.direct },
      { label: 'Q=200', intercept: 36.11, slope: -0.121, max: 180, color: PALETTE.green },
      { label: 'Q=300', intercept: 52.949, slope: -0.2, max: 180, color: PALETTE.red },
    ];
    const length: RegressionItem[] = [
      { label: 'n=1', intercept: 21.298, slope: -0.164, max: 60, color: PALETTE.direct },
      { label: 'n=2', intercept: 28.688, slope: -0.122, max: 120, color: PALETTE.paper },
      { label: 'n=3', intercept: 36.11, slope: -0.121, max: 180, color: PALETTE.green },
      { label: 'n=4', intercept: 42.379, slope: -0.132, max: 240, color: PALETTE.violet },
    ];
    const toSeries = (items: RegressionItem[]): PlotSeries[] => items.map((item, index) => ({
      label: item.label,
      color: item.color,
      dash: index >= 3 ? [6, 3] : undefined,
      points: linspace(0, item.max, 61).map((x) => ({ x, y: item.intercept + item.slope * x })),
    }));
    const panels: PlotPanel[] = [
      { label: '(a)', xLabel: '水平裂隙距离 x (cm)', yLabel: '报告孔压水头 H (cm)', series: toSeries(flow) },
      { label: '(b)', xLabel: '水平裂隙距离 x (cm)', yLabel: '报告孔压水头 H (cm)', series: toSeries(length) },
    ];
    const header = 'module_id,figure_reference,source_class,condition,slope,intercept_cm,x_max_cm,equation,status';
    const rows = [
      ...flow.map((item) => ['reported_regression', 'Fig5', 'reported_equation', item.label, item.slope, item.intercept, item.max, `H=${item.intercept}${item.slope}x`, 'raw_points_unavailable'].join(',')),
      ...length.map((item) => ['reported_regression', 'Fig6', 'reported_equation', item.label, item.slope, item.intercept, item.max, `H=${item.intercept}${item.slope}x`, 'raw_points_unavailable'].join(',')),
    ];
    return { panels, csvText: [header, ...rows].join('\n') };
  }, [activeModule]);

  const baselineFigure = useMemo(() => {
    const direct = baseCalculation.direct;
    if (!direct) return null;
    const paper = baseCalculation.paperProfile;
    const panels: PlotPanel[] = [
      {
        label: '(a)',
        xLabel: '归一化投影距离  x/S',
        yLabel: '总水头 H (m)',
        xDomain: [0, 1],
        series: [
          {
            label: '直接 ODE',
            color: PALETTE.direct,
            points: direct.normalizedX.map((x, index) => ({ x, y: direct.headM[index] })),
          },
          ...(paper ? [{
            label: '手稿近似',
            color: PALETTE.paper,
            dash: [6, 4],
            points: paper.normalizedX.map((x, index) => ({ x, y: paper.headM[index] })),
          } satisfies PlotSeries] : []),
          {
            label: '含水层顶板/滑面',
            color: PALETTE.neutral,
            dash: [2, 3],
            width: 0.9,
            points: direct.normalizedX.map((x, index) => ({ x, y: direct.roofM[index] })),
          },
        ],
      },
      {
        label: '(b)',
        xLabel: '归一化投影距离  x/S',
        yLabel: '滑面孔隙水压力 (kPa)',
        xDomain: [0, 1],
        series: [
          {
            label: '直接 ODE',
            color: PALETTE.direct,
            points: direct.normalizedX.map((x, index) => ({
              x,
              y: direct.slidingPressureHeadM[index] * params.waterUnitWeightKNM3,
            })),
          },
          ...(paper ? [{
            label: '手稿近似',
            color: PALETTE.paper,
            dash: [6, 4],
            points: paper.normalizedX.map((x, index) => ({
              x,
              y: paper.slidingPressureHeadM[index] * params.waterUnitWeightKNM3,
            })),
          } satisfies PlotSeries] : []),
        ],
      },
    ];
    const header = 'module_id,source_class,x_over_S,x_projected_m,k_m_s,direct_head_m,manuscript_head_m,direct_sliding_pressure_head_m,direct_sliding_pressure_kpa';
    const rows = direct.normalizedX.map((x, index) => [
      'baseline',
      'live_calculation',
      x,
      direct.xM[index],
      direct.kMPerS[index],
      direct.headM[index],
      paper?.headM[index] ?? '',
      direct.slidingPressureHeadM[index],
      direct.slidingPressureHeadM[index] * params.waterUnitWeightKNM3,
    ].join(','));
    return { panels, csvText: [header, ...rows].join('\n') };
  }, [baseCalculation.direct, baseCalculation.paperProfile, params.waterUnitWeightKNM3]);

  const direct = baseCalculation.direct;
  const paperMetric = baseCalculation.paperMetric;
  const uniformSegments = useMemo(
    () => [params.referenceKMPerS, params.referenceKMPerS, params.referenceKMPerS] as const,
    [params.referenceKMPerS],
  );
  const displayedKProfile = kProfiles.find(
    (item): item is { scenario: KScenario; profile: ProfileResult } =>
      item.scenario.key === slopeScenarioKey && 'profile' in item,
  );
  const schematicProfile = displayedKProfile?.profile ?? direct;
  const schematicSegments = displayedKProfile?.scenario.segmentKMPerS ?? uniformSegments;
  const schematicLabel = displayedKProfile
    ? `${displayedKProfile.scenario.key} · ${displayedKProfile.scenario.label}`
    : `均质 K · ${(params.referenceKMPerS * 1e6).toFixed(2)}×10⁻⁶ m/s`;

  const updateSensitivity = (key: keyof SensitivitySetting, value: number) => {
    setSensitivitySettings((current) => ({
      ...current,
      [sensitivityVariable]: { ...current[sensitivityVariable], [key]: value },
    }));
  };

  const toggleThickness = (value: number) => {
    setThicknesses((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value].sort((a, b) => a - b),
    );
  };

  const toggleScenario = (key: string) => {
    let next = selectedScenarios;
    if (selectedScenarios.includes(key)) {
      if (selectedScenarios.length === 1) return;
      next = selectedScenarios.filter((item) => item !== key);
    } else {
      if (selectedScenarios.length >= 3) return;
      next = [...selectedScenarios, key];
    }
    setSelectedScenarios(next);
    if (!next.includes(slopeScenarioKey)) setSlopeScenarioKey(next[0]);
    if (!selectedScenarios.includes(key)) setSlopeScenarioKey(key);
  };

  const moduleControls = (
    <div className="mt-5 border-t border-[#D9DDD8] pt-4">
      <div className="mb-3 flex items-center gap-2">
        <SlidersHorizontal className="size-3.5 text-[#526873]" />
        <p className="text-[12px] font-semibold">当前模块设置</p>
      </div>
      {activeModule === 'baseline' ? (
        <p className="rounded-lg bg-[#EEF2EF] px-3 py-2.5 text-[10.5px] leading-relaxed text-[#626964]">
          同时显示直接 ODE 与手稿平均厚度近似；若近似公式超出适用分支，仍保留直接 ODE 结果。
        </p>
      ) : null}
      {activeModule === 'sensitivity' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-1.5">
            {(['q', 'K', 'M', 'L'] as SensitivityVariable[]).map((variable) => (
              <button
                key={variable}
                type="button"
                onClick={() => setSensitivityVariable(variable)}
                className={`rounded-md border px-2 py-1.5 font-mono text-[11px] ${sensitivityVariable === variable ? 'border-[#93AAB6] bg-[#E7EEF2] font-semibold text-[#304B5E]' : 'border-[#D7DAD6] bg-white text-[#676E6A]'}`}
              >
                {variable}
              </button>
            ))}
          </div>
          <NumberField id="sens-min" label="扫描最小值" value={sensitivitySettings[sensitivityVariable].minimum} unit={SENSITIVITY_META[sensitivityVariable].unit} step={0.1} onChange={(value) => updateSensitivity('minimum', value)} />
          <NumberField id="sens-max" label="扫描最大值" value={sensitivitySettings[sensitivityVariable].maximum} unit={SENSITIVITY_META[sensitivityVariable].unit} step={0.1} onChange={(value) => updateSensitivity('maximum', value)} />
          <NumberField id="sens-points" label="采样点数" value={sensitivitySettings[sensitivityVariable].points} unit="2–401" step={1} onChange={(value) => updateSensitivity('points', Math.round(value))} />
        </div>
      ) : null}
      {activeModule === 'combined' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            {(['direct', 'manuscript'] as const).map((model) => (
              <button
                key={model}
                type="button"
                onClick={() => setCombinedModel(model)}
                className={`rounded-md border px-2 py-1.5 text-[10.5px] ${combinedModel === model ? 'border-[#93AAB6] bg-[#E7EEF2] font-semibold text-[#304B5E]' : 'border-[#D7DAD6] bg-white text-[#676E6A]'}`}
              >
                {model === 'direct' ? '直接 ODE' : '手稿近似'}
              </button>
            ))}
          </div>
          <NumberField id="ratio-min" label="q/K 最小值" value={ratioMinimum} unit="m" step={0.5} onChange={setRatioMinimum} />
          <NumberField id="ratio-max" label="q/K 最大值" value={ratioMaximum} unit="m" step={0.5} onChange={setRatioMaximum} />
          <NumberField id="ratio-points" label="采样点数" value={ratioPoints} unit="2–401" step={1} onChange={(value) => setRatioPoints(Math.round(value))} />
          <div>
            <p className="mb-1.5 text-[11px] font-semibold">厚度 M (m)</p>
            <div className="flex flex-wrap gap-1.5">
              {[10, 15, 20, 25, 30].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => toggleThickness(value)}
                  className={`rounded-full border px-2.5 py-1 font-mono text-[10px] ${thicknesses.includes(value) ? 'border-[#8DB2A4] bg-[#EAF3EF] font-semibold text-[#356C5C]' : 'border-[#D7DAD6] bg-white text-[#777D79]'}`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {activeModule === 'kx' ? (
        <div className="space-y-3">
          <NumberField id="ratio-f" label="第 1 类（细）K/K₀" value={kRatios.fine} unit="比例" step={0.1} onChange={(value) => setKRatios((current) => ({ ...current, fine: value }))} />
          <NumberField id="ratio-m" label="第 2 类（中）K/K₀" value={kRatios.medium} unit="比例" step={0.1} onChange={(value) => setKRatios((current) => ({ ...current, medium: value }))} />
          <NumberField id="ratio-c" label="第 3 类（粗）K/K₀" value={kRatios.coarse} unit="比例" step={0.1} onChange={(value) => setKRatios((current) => ({ ...current, coarse: value }))} />
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold">对比方案</p>
              <span className="text-[9.5px] text-[#7A817D]">最多 3 个</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {kScenarios.map((scenario) => (
                <button
                  key={scenario.key}
                  type="button"
                  onClick={() => toggleScenario(scenario.key)}
                  className={`rounded-md border px-1.5 py-1.5 font-mono text-[9.5px] ${selectedScenarios.includes(scenario.key) ? 'border-[#9AAEB8] bg-[#E8EEF1] font-semibold text-[#304B5E]' : 'border-[#D7DAD6] bg-white text-[#777D79]'}`}
                >
                  {scenario.key}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="slope-scenario" className="text-[11px] font-semibold">斜坡剖面显示</Label>
            <select
              id="slope-scenario"
              value={slopeScenarioKey}
              onChange={(event) => setSlopeScenarioKey(event.target.value)}
              className="h-9 w-full rounded-md border border-[#D7DAD6] bg-white px-2.5 text-[11px] outline-none focus:border-[#93AAB6]"
            >
              {selectedScenarios.map((key) => <option key={key} value={key}>{key}</option>)}
            </select>
          </div>
          <p className="rounded-lg bg-[#FFF6E8] px-3 py-2.5 text-[10px] leading-relaxed text-[#80622D]">
            F/M/C 分别表示低渗（细）/基准（中）/高渗（粗）；如 FMC 表示沿 x 方向低→基准→高。0.5/1/2 为演示假设，并非实测 K 值。
          </p>
        </div>
      ) : null}
      {activeModule === 'manuscript' ? (
        <p className="rounded-lg bg-[#EEF2EF] px-3 py-2.5 text-[10.5px] leading-relaxed text-[#626964]">
          旧图反推参数、表 2 实时重算、报告方程重绘严格分开；实验回归与稳定性参考不随参数变化。
        </p>
      ) : null}
    </div>
  );

  return (
    <main className="min-h-screen bg-[#F2F4F1] text-[#252A27]">
      <header className="sticky top-0 z-30 border-b border-[#D8DCD7] bg-[#F8F9F7]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-4 px-4 py-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#304B5E] text-white shadow-sm">
              <Waves className="size-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[16px] font-semibold tracking-[-0.015em]">近水平地层水压力计算工作台</h1>
              <p className="truncate text-[11px] text-[#6E7571]">稳态剖面 · 参数敏感性 · 空间 K(x) · 手稿复现</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#C9D7D1] bg-[#EEF5F2] px-2.5 py-1 text-[11px] font-medium text-[#356C5C] sm:flex">
              <Activity className="size-3.5" />
              本地实时计算
            </span>
            <Button variant="outline" size="sm" onClick={resetAll}>
              <RotateCcw data-icon="inline-start" />
              恢复默认
            </Button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1680px] gap-1 overflow-x-auto px-4 lg:px-6" aria-label="计算模块">
          {MODULES.map((module) => (
            <button
              key={module.id}
              type="button"
              onClick={() => setActiveModule(module.id)}
              className={`relative shrink-0 px-3 pb-2.5 pt-1 text-[12px] font-medium transition-colors ${activeModule === module.id ? 'text-[#304B5E]' : 'text-[#747B77] hover:text-[#343936]'}`}
            >
              {module.label}
              {activeModule === module.id ? <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#3B5B92]" /> : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="mx-auto grid max-w-[1680px] gap-4 px-4 py-4 lg:grid-cols-[310px_minmax(0,1fr)] lg:px-6">
        <aside className="self-start rounded-xl border border-[#D9DDD8] bg-[#F8F9F7] p-4 lg:sticky lg:top-[108px] lg:max-h-[calc(100vh-124px)] lg:overflow-y-auto">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <p className="text-[12px] font-semibold">基准参数</p>
              <p className="mt-0.5 text-[10px] text-[#777D79]">修改后自动重算当前模块</p>
            </div>
            <span className="rounded-md bg-[#E8ECE8] px-2 py-1 text-[10px] font-semibold text-[#5E6661]">
              {preset === 'table2' ? '手稿表 2' : preset === 'legacy' ? '旧图参数' : '自定义'}
            </span>
          </div>
          <div className="mb-4 grid grid-cols-2 gap-2">
            <Button variant={preset === 'table2' ? 'default' : 'outline'} size="sm" onClick={() => applyPreset('table2')}>表 2 默认</Button>
            <Button variant={preset === 'legacy' ? 'default' : 'outline'} size="sm" onClick={() => applyPreset('legacy')}>旧图复刻</Button>
          </div>
          <div className="space-y-3.5">
            <NumberField id="length" label="含水层长度  L" value={params.slopeLengthM} unit="m" step={10} onChange={(value) => setParameter('slopeLengthM', value)} />
            <NumberField id="thickness" label="有效厚度  M" value={params.aquiferThicknessM} unit="m" step={1} onChange={(value) => setParameter('aquiferThicknessM', value)} />
            <NumberField id="alpha" label="地层倾角  α" value={params.alphaDeg} unit="°" step={0.5} onChange={(value) => setParameter('alphaDeg', value)} />
            <NumberField id="q" label="单宽流量  q" value={params.dischargeM2S} unit="×10⁻⁵ m²/s" step={0.1} scale={1e-5} onChange={(value) => setParameter('dischargeM2S', value)} />
            <NumberField id="h3" label="出口水头  H₃" value={params.outletHeadM} unit="m" step={0.5} onChange={(value) => setParameter('outletHeadM', value)} />
            <NumberField id="k" label="参考渗透系数  K₀" value={params.referenceKMPerS} unit="×10⁻⁶ m/s" step={0.1} scale={1e-6} onChange={(value) => setParameter('referenceKMPerS', value)} />
          </div>
          <details className="mt-4 rounded-lg border border-[#D9DDD8] bg-white px-3 py-2.5">
            <summary className="cursor-pointer text-[10.5px] font-semibold text-[#4C5550]">高级设置</summary>
            <div className="mt-3 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="grid" className="text-[11px] font-semibold">积分网格</Label>
                <select
                  id="grid"
                  value={params.nNodes}
                  onChange={(event) => {
                    setPreset('custom');
                    setParams((current) => ({ ...current, nNodes: Number(event.target.value) }));
                  }}
                  className="h-9 w-full rounded-md border border-[#D7DAD6] bg-white px-2.5 text-[11px] outline-none focus:border-[#93AAB6]"
                >
                  <option value={301}>301 · 快速</option>
                  <option value={1201}>1201 · 标准</option>
                  <option value={3001}>3001 · 精细</option>
                </select>
              </div>
              <NumberField id="gamma" label="水容重 γw" value={params.waterUnitWeightKNM3} unit="kN/m³" step={0.01} onChange={(value) => {
                setPreset('custom');
                setParams((current) => ({ ...current, waterUnitWeightKNM3: value }));
              }} />
            </div>
          </details>
          <div className="mt-4 rounded-lg border border-[#D9DDD8] bg-white px-3 py-2.5 text-[10.5px] leading-relaxed text-[#626964]">
            <p><strong className="font-semibold text-[#353A37]">单位：</strong> q 为单宽流量 m²/s；q/K 的量纲为 m。</p>
          </div>
          {moduleControls}
        </aside>

        <section className="min-w-0 space-y-4">
          {baseCalculation.error ? <ErrorPanel message={baseCalculation.error} /> : null}
          {direct && schematicProfile ? (
            <>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <MetricCard label="后缘水头 H₁" value={schematicProfile.rearHeadM.toFixed(3)} unit="m" accent={PALETTE.direct} />
                <MetricCard label="后缘承压长度 L₁" value={schematicProfile.confinedLengthM.toFixed(3)} unit="m" accent={PALETTE.green} />
                <MetricCard label="承压长度比 L₁/L" value={(schematicProfile.confinedFraction * 100).toFixed(2)} unit="%" accent={PALETTE.paper} />
                <MetricCard label="最大滑面孔压" value={(schematicProfile.maxSlidingPressureHeadM * params.waterUnitWeightKNM3).toFixed(3)} unit="kPa" accent={PALETTE.violet} />
              </div>

              <FigureCard
                title="近水平地层水力概念模型"
                description="参照手稿图 3：几何与当前参数联动，D 点由 H−顶板=0 实时求得；不是瞬态数值模拟。"
                status={<span className="rounded-full bg-[#EAF0F4] px-2 py-1 text-[10px] text-[#3B5B92]">{formatRegime(schematicProfile.regime)}</span>}
              >
                <SlopeSchematic
                  params={params}
                  profile={schematicProfile}
                  segmentKMPerS={schematicSegments}
                  scenarioLabel={schematicLabel}
                  downloadName={`slope_model_${activeModule}`}
                />
              </FigureCard>

              {activeModule === 'baseline' && baselineFigure ? (
                <>
                  <FigureCard
                    title="基准水头与滑面压力剖面"
                    description="图内不放描述性图名；导出仅提供 PNG 与当前计算数据 CSV。"
                    status={
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded-full bg-[#EAF0F4] px-2 py-1 text-[#3B5B92]">直接 ODE</span>
                        {paperMetric ? <span className="rounded-full bg-[#F8F0E3] px-2 py-1 text-[#9A6820]">手稿近似 L₁={paperMetric.confinedLengthM.toFixed(2)} m</span> : null}
                      </div>
                    }
                  >
                    <ScientificFigure panels={baselineFigure.panels} downloadName="baseline_hydraulic_profiles" ariaLabel="基准总水头和滑面孔隙水压力剖面" csvText={baselineFigure.csvText} />
                  </FigureCard>
                  {baseCalculation.paperError ? (
                    <div className="rounded-xl border border-[#E6D2A8] bg-[#FFF9ED] p-4 text-[11px] leading-relaxed text-[#80622D]">
                      手稿近似未显示：{baseCalculation.paperError}。直接 ODE 仍有效。
                    </div>
                  ) : null}
                </>
              ) : null}

              {activeModule === 'sensitivity' ? (
                sensitivityFigure && 'error' in sensitivityFigure ? <ErrorPanel message={sensitivityFigure.error ?? '当前扫描设置无效。'} /> : sensitivityFigure ? (
                  <FigureCard
                    title={`${SENSITIVITY_META[sensitivityVariable].label}敏感性`}
                    description={sensitivityVariable === 'K' ? 'K 已作为横轴变量；每个横轴点内部仍采用均质 K 计算。' : '浅灰竖线表示当前基准参数位置。'}
                  >
                    <ScientificFigure panels={sensitivityFigure.panels} downloadName={`sensitivity_${sensitivityVariable}`} ariaLabel={`${SENSITIVITY_META[sensitivityVariable].label}对后缘水头与承压长度的影响`} csvText={sensitivityFigure.csvText} />
                  </FigureCard>
                ) : null
              ) : null}

              {activeModule === 'combined' ? (
                combinedFigure && 'error' in combinedFigure ? <ErrorPanel message={combinedFigure.error ?? '当前组合设置无效。'} /> : combinedFigure ? (
                  <FigureCard
                    title="补给–排水比 q/K 与厚度 M 的组合响应"
                    description="q/K 的量纲为 m；不同颜色表示不同含水层厚度。"
                    status={<span className="rounded-full bg-[#EAF0F4] px-2 py-1 text-[10px] text-[#3B5B92]">{combinedModel === 'direct' ? '直接 ODE' : '手稿近似'}</span>}
                  >
                    <ScientificFigure panels={combinedFigure.panels} downloadName={`q_over_k_m_${combinedModel}`} ariaLabel="q比K与含水层厚度组合响应" csvText={combinedFigure.csvText} />
                  </FigureCard>
                ) : null
              ) : null}

              {activeModule === 'kx' ? (
                kxFigure && 'error' in kxFigure ? <ErrorPanel message={kxFigure.error ?? '当前 K(x) 设置无效。'} /> : kxFigure ? (
                  <FigureCard
                    title="三段空间变渗透系数 K(x)"
                    description="三段等长；改变顺序会改变水头梯度和承压范围，不用单一平均 K 替代。"
                    status={<span className="rounded-full bg-[#FFF6E8] px-2 py-1 text-[10px] text-[#80622D]">演示比例，非实测值</span>}
                  >
                    <ScientificFigure panels={kxFigure.panels} downloadName="spatial_k_scenarios" ariaLabel="空间变渗透系数方案与孔压响应" csvText={kxFigure.csvText} />
                  </FigureCard>
                ) : null
              ) : null}

              {activeModule === 'manuscript' ? (
                <>
                  {manuscriptReproduction ? (
                    <FigureCard
                      title="原稿公式复刻与当前参数重算"
                      description="旧图参数为反推复刻值（α=4°、K₀=3.0×10⁻⁶ m/s）；当前曲线随左侧参数实时更新。"
                    >
                      <ScientificFigure panels={manuscriptReproduction.panels} downloadName="manuscript_formula_reproduction" ariaLabel="手稿图8相关公式复刻与当前参数重算" csvText={manuscriptReproduction.csvText} />
                    </FigureCard>
                  ) : null}
                  {reportedRegressionFigure ? (
                    <FigureCard
                      title="实验报告回归方程重绘"
                      description="仅按手稿印刷方程重绘；没有原始传感器点、残差或重新拟合过程。"
                      status={<span className="rounded-full bg-[#F1ECEF] px-2 py-1 text-[10px] text-[#765D70]">静态参考</span>}
                    >
                      <ScientificFigure panels={reportedRegressionFigure.panels} downloadName="reported_experimental_regressions" ariaLabel="手稿报告的实验线性回归方程" csvText={reportedRegressionFigure.csvText} />
                    </FigureCard>
                  ) : null}
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-[#D9DDD8] bg-[#F8F9F7] p-4">
                      <div className="flex items-center gap-2 text-[11px] font-semibold text-[#3B5B92]"><BookOpenText className="size-4" />公式边界</div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-[#656D68]">手稿明确给出混合承压–潜水分支；网页对全潜水/全承压边界作程序化补全，并单独标识模型状态。</p>
                    </div>
                    <div className="rounded-xl border border-[#D9DDD8] bg-[#F8F9F7] p-4">
                      <div className="flex items-center gap-2 text-[11px] font-semibold text-[#3F8F7A]"><Boxes className="size-4" />稳定性参考</div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-[#656D68]">手稿缺少完整稳定性控制方程，因此 Mod1–4 数字化曲线不接入实时参数，避免把图片转录误当新计算。</p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E6D2A8] bg-[#FFF9ED] p-4 text-[11px] leading-relaxed text-[#80622D]">
                    稿件图 9 的 q/K 单位已纠正为 m；图 8b 正文阈值符号存在疑误，网页以公式计算曲线为准。
                  </div>
                </>
              ) : null}
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}
