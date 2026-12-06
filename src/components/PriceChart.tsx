import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { MonthRow, Zone } from '../lib/types.ts';
import { type Measure, type PriceOptions, consumerPrice, measureInfo, spotOre } from '../lib/prices.ts';
import { fmt1, monthLabel } from '../lib/format.ts';

echarts.use([LineChart, GridComponent, TooltipComponent, DataZoomComponent, SVGRenderer]);

export interface ChartTheme {
  zone: Record<Zone, string>;
  text: string;
  muted: string;
  grid: string;
  surface: string;
}

interface Props {
  months: string[];
  byZone: Map<Zone, Map<string, MonthRow>>;
  zones: Zone[];
  measures: Measure[];
  opts: PriceOptions;
  theme: ChartTheme;
  /** Användarens fakturapriser, redan omräknade till samma bas som linjerna (månad → öre/kWh). */
  invoice?: { label: string; values: Map<string, number> } | null;
}

export default function PriceChart({ months, byZone, zones, measures, opts, theme, invoice }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const c = echarts.init(el.current!, undefined, { renderer: 'svg' });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current!);
    const hide = () => c.dispatchAction({ type: 'hideTip' });
    window.addEventListener('scroll', hide, { passive: true });
    return () => {
      window.removeEventListener('scroll', hide);
      ro.disconnect();
      c.dispose();
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const series = zones.flatMap((zone) =>
      measures.map((m) => {
        const rows = byZone.get(zone);
        return {
          id: `${zone}-${m}`,
          name: `${zone} ${measureInfo(m).label.toLowerCase()}`,
          type: 'line' as const,
          showSymbol: false,
          symbolSize: 8,
          connectNulls: false,
          lineStyle: { width: m === 'profileWeighted' ? 2.5 : 2, type: measureInfo(m).line, color: theme.zone[zone] },
          itemStyle: { color: theme.zone[zone] },
          emphasis: { focus: 'series' as const },
          data: months.map((month) => {
            const r = rows?.get(month);
            const v = r ? consumerPrice(spotOre(r, m), opts) : null;
            return v == null ? null : Math.round(v * 100) / 100;
          }),
        };
      }),
    );
    const allSeries: any[] = [...series];
    if (invoice && invoice.values.size) {
      allSeries.push({
        id: 'invoice',
        name: invoice.label,
        type: 'line',
        showSymbol: true,
        symbol: 'circle',
        symbolSize: 8,
        connectNulls: false,
        lineStyle: { width: 2, color: theme.text },
        itemStyle: { color: theme.text, borderColor: theme.surface, borderWidth: 2 },
        z: 5,
        data: months.map((mo) => {
          const v = invoice.values.get(mo);
          return v == null ? null : Math.round(v * 100) / 100;
        }),
      });
    }
    // Behåll användarens zoom när serierna ändras; första gången visas de senaste fem åren.
    const prevZoom = (c.getOption()?.dataZoom as Array<{ start?: number; end?: number }> | undefined)?.[0];
    const defaultStart = Math.max(0, 100 - (60 / Math.max(months.length, 1)) * 100);
    c.setOption(
      {
        animation: false,
        grid: { left: 8, right: 16, top: 16, bottom: 64, containLabel: true },
        tooltip: {
          trigger: 'axis',
          // Göm tooltip när sidan scrollas på pekskärm.
          triggerOn: coarse ? 'click' : 'mousemove|click',
          confine: true,
          backgroundColor: theme.surface,
          borderColor: theme.grid,
          textStyle: { color: theme.text },
          axisPointer: { type: 'line', lineStyle: { color: theme.muted } },
          formatter: (params: any) => {
            const list = (Array.isArray(params) ? params : [params]) as Array<{ seriesId: string; seriesName: string; value: number | null; dataIndex: number }>;
            const month = months[list[0]?.dataIndex ?? 0]!;
            const incomplete = zones.some((z) => byZone.get(z)?.get(month)?.complete === false);
            const lines = list
              .filter((p) => p.value != null)
              .map((p) => {
                let swatch: string;
                if (p.seriesId === 'invoice') {
                  swatch = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${theme.text};vertical-align:middle;margin:0 9px 0 3px"></span>`;
                } else {
                  const [zone, m] = p.seriesId.split('-') as [Zone, Measure];
                  swatch = `<span style="display:inline-block;width:14px;height:0;border-top:2px ${measureInfo(m).line} ${theme.zone[zone]};vertical-align:middle;margin-right:6px"></span>`;
                }
                return `<div style="display:flex;justify-content:space-between;gap:16px"><span>${swatch}${p.seriesName}</span><b>${fmt1(p.value)}</b></div>`;
              })
              .join('');
            return `<div style="font-weight:600;margin-bottom:4px">${monthLabel(month)}${incomplete ? ' (ofullständig)' : ''}</div>${lines}<div style="color:${theme.muted};margin-top:4px">öre/kWh</div>`;
          },
        },
        xAxis: {
          type: 'category',
          data: months,
          boundaryGap: false,
          axisLabel: { color: theme.muted, formatter: (v: string) => monthLabel(v), hideOverlap: true },
          axisLine: { lineStyle: { color: theme.grid } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: theme.muted, formatter: (v: number) => fmt1(v).replace(',0', '') },
          splitLine: { lineStyle: { color: theme.grid } },
        },
        dataZoom: [
          {
            type: 'slider',
            start: prevZoom?.start ?? defaultStart,
            end: prevZoom?.end ?? 100,
            height: 24,
            bottom: 8,
            labelFormatter: (_: number, v: string) => monthLabel(v),
            textStyle: { color: theme.muted },
            borderColor: theme.grid,
          },
          // På pekskärm skulle zoom/panorering i diagrammet fånga svepet, så där används bara reglaget.
          ...(coarse ? [] : [{ type: 'inside', start: prevZoom?.start ?? defaultStart, end: prevZoom?.end ?? 100, zoomOnMouseWheel: 'shift' }]),
        ],
        series: allSeries,
      },
      { replaceMerge: ['series'] },
    );
  }, [months, byZone, zones, measures, opts, theme, invoice]);

  return <div ref={el} className="chart" role="img" aria-label="Linjediagram över månadsmedelpriser per elområde. Samma värden finns i tabellen nedanför." />;
}
