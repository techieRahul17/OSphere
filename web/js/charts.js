// ECharts wrappers in the OSphere style. echarts is loaded globally from /vendor/echarts.min.js.
/* global echarts */
import { planChart, describeChart, durationAt, durationAxis } from "./chartplan.js";
import { duration } from "./ui.js";

// Amber is reserved for stars; other series use the cooler hues.
export const SERIES = ["#6ca6e8", "#4cc2b0", "#a595e6", "#e0707c", "#d6a35c", "#8fa3b8"];
export const STAR = "#f2b33d";

const AXIS_TEXT = "#8492a2"; // --text-3
const GRID = "#222c38";
const SURFACE = "#161e28"; // --surface
const instances = new Set();

const base = {
  backgroundColor: "transparent",
  color: SERIES,
  animationDuration: 400,
  textStyle: { fontFamily: "Plex Sans, system-ui, sans-serif", color: "#a5b1c0" },
  grid: { left: 4, right: 12, top: 34, bottom: 4, containLabel: true },
  tooltip: {
    trigger: "axis",
    backgroundColor: "#1d2733",
    borderColor: "#37455a",
    padding: [10, 12],
    extraCssText: "border-radius:8px;box-shadow:0 12px 32px rgba(5,8,12,.5)",
    textStyle: { color: "#e7ecf2", fontSize: 12.5 },
    axisPointer: { lineStyle: { color: "#394656" }, shadowStyle: { color: "rgba(108,166,232,0.06)" } },
  },
  // A single scrolling row: on narrow screens a wrapped legend would run into the plot.
  legend: {
    type: "scroll",
    top: 0,
    left: 0,
    right: 0,
    textStyle: { color: "#a5b1c0" },
    icon: "rect",
    itemWidth: 10,
    itemHeight: 3,
    itemGap: 16,
    pageIconColor: "#a5b1c0",
    pageIconInactiveColor: "#394656",
    pageTextStyle: { color: AXIS_TEXT },
  },
};

const axis = (type, extra = {}) => ({
  type,
  axisLine: { lineStyle: { color: GRID } },
  axisTick: { show: false },
  axisLabel: { color: AXIS_TEXT, hideOverlap: true },
  splitLine: { show: type === "value", lineStyle: { color: GRID } },
  ...extra,
});

export const shortNumber = (v) =>
  v >= 1e6 ? +(v / 1e6).toFixed(1) + "M" : v >= 1e3 ? +(v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + "K" : v;

function mount(el, option, description) {
  if (!el) return null;
  el.innerHTML = "";
  // Canvas charts are invisible to screen readers; expose a one-sentence summary instead.
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", description);
  const chart = echarts.init(el, null, { renderer: "canvas" });
  chart.setOption({ ...base, ...option });
  instances.add(chart);
  return chart;
}

/** Disposes every chart; call before replacing a view. */
export function disposeAll() {
  for (const c of instances) c.dispose();
  instances.clear();
}
globalThis.addEventListener?.("resize", () => instances.forEach((c) => c.resize()));

export function lineChart(el, { x, series, area = false, stack = false, colors, marks, endLabels = false }) {
  // Names at the line ends replace the legend where there is room for them.
  const direct = endLabels && el?.clientWidth >= 720;
  return mount(
    el,
    {
      color: colors || SERIES,
      legend: { ...base.legend, show: series.length > 1 && !direct },
      grid: direct ? { ...base.grid, top: 12, right: 150 } : { ...base.grid, right: 28 },
      xAxis: axis("category", { data: x, boundaryGap: false }),
      yAxis: axis("value", { axisLabel: { color: AXIS_TEXT, formatter: shortNumber } }),
      series: series.map((s, i) => ({
        type: "line",
        name: s.name,
        data: s.data,
        showSymbol: false,
        stack: stack ? "total" : undefined,
        lineStyle: { width: 2 },
        ...(direct
          ? {
              endLabel: {
                show: true,
                formatter: "{a}",
                color: "inherit",
                fontSize: 12.5,
                width: 138,
                overflow: "truncate",
              },
              labelLayout: { moveOverlap: "shiftY" },
            }
          : {}),
        areaStyle: area || stack ? { opacity: stack ? 0.55 : 0.12 } : undefined,
        emphasis: { focus: "series" },
        ...(i === 0 && marks ? markOptions(marks) : {}),
      })),
    },
    describeChart("line", { x, series })
  );
}

export function barChart(el, { x, series, horizontal = false, colors }) {
  const cat = axis("category", {
    data: x,
    axisLabel: {
      color: AXIS_TEXT,
      hideOverlap: !horizontal,
      interval: horizontal ? 0 : "auto",
      width: horizontal ? 180 : undefined,
      overflow: "truncate",
    },
  });
  const val = axis("value", { axisLabel: { color: AXIS_TEXT, formatter: shortNumber } });
  return mount(
    el,
    {
      color: colors || SERIES,
      legend: { ...base.legend, show: series.length > 1 },
      tooltip: { ...base.tooltip, axisPointer: { type: "shadow" } },
      xAxis: horizontal ? val : cat,
      yAxis: horizontal ? { ...cat, inverse: true } : val,
      series: series.map((s) => ({
        type: "bar",
        name: s.name,
        data: s.data,
        barMaxWidth: 22,
        itemStyle: { borderRadius: horizontal ? [0, 2, 2, 0] : [2, 2, 0, 0] },
      })),
    },
    describeChart("bar", { x, series })
  );
}

/** Median and 90th percentile durations per month on a logarithmic axis, since they often differ a hundredfold. */
export function durationChart(el, { x, p50, p90, name }) {
  const { min, max, ticks } = durationAxis([...p50, ...p90]);
  const at = ticks.map((t) => t.at);
  const known = p50.map((h, i) => [x[i], h]).filter(([, h]) => h !== null);
  const line = (label, hours, style) => ({
    type: "line",
    name: label,
    data: hours.map(durationAt),
    symbolSize: 5,
    connectNulls: false,
    ...style,
  });
  return mount(
    el,
    {
      // Fixed margins: containLabel does not measure custom tick labels.
      grid: { left: 64, right: 28, top: 34, bottom: 28 },
      legend: base.legend,
      tooltip: {
        ...base.tooltip,
        formatter: (items) => {
          const i = items[0].dataIndex;
          if (p50[i] === null) return `${x[i]}<br>Too few pull requests to measure`;
          return `${x[i]}<br>Median <b>${duration(p50[i])}</b><br>90% within <b>${duration(p90[i])}</b>`;
        },
      },
      xAxis: axis("category", { data: x, boundaryGap: false }),
      yAxis: axis("value", {
        min,
        max,
        axisTick: { show: false, customValues: at },
        axisLabel: {
          color: AXIS_TEXT,
          customValues: at,
          formatter: (v) => ticks.find((t) => Math.abs(t.at - v) < 1e-6)?.label ?? "",
        },
      }),
      series: [
        line("Median", p50, { lineStyle: { width: 2.4, color: SERIES[0] }, itemStyle: { color: SERIES[0] } }),
        line("90th percentile", p90, {
          lineStyle: { width: 1.6, type: "dashed", color: SERIES[5] },
          itemStyle: { color: SERIES[5] },
        }),
      ],
    },
    `${name} per month from ${x[0]} to ${x.at(-1)}. The latest measured median is ${duration(known.at(-1)[1])}, in ${known.at(-1)[0]}.`
  );
}

/** Shares from 0 to 1 as lines on a fixed 0 to 100% axis; null leaves a gap. */
export function shareChart(el, { x, series, description }) {
  const percent = (v) => (v === null || v === undefined ? "not enough data" : `${Math.round(v * 100)}%`);
  return mount(
    el,
    {
      legend: base.legend,
      grid: { ...base.grid, right: 28 },
      tooltip: { ...base.tooltip, valueFormatter: percent },
      xAxis: axis("category", { data: x, boundaryGap: false }),
      yAxis: axis("value", { min: 0, max: 1, interval: 0.25, axisLabel: { color: AXIS_TEXT, formatter: percent } }),
      series: series.map((s) => ({
        type: "line",
        name: s.name,
        data: s.data,
        symbolSize: 5,
        showSymbol: false,
        lineStyle: { width: 2 },
      })),
    },
    description
  );
}

/** Shaded periods and labelled lines on the category axis, from chartMarks() in datanotes.js. */
function markOptions({ areas = [], lines = [] }) {
  const label = { color: AXIS_TEXT, fontSize: 11 };
  return {
    markArea: areas.length
      ? {
          silent: true,
          itemStyle: { color: "rgba(224, 112, 124, 0.10)" },
          label: { ...label, position: "insideTop" },
          data: areas.map((a) => [{ xAxis: a.start, name: a.label }, { xAxis: a.end }]),
        }
      : undefined,
    markLine: lines.length
      ? {
          silent: true,
          symbol: "none",
          lineStyle: { color: AXIS_TEXT, type: "dashed", width: 1 },
          label: { ...label, formatter: "{b}", position: "insideEndTop" },
          data: lines.map((l) => ({ xAxis: l.at, name: l.label })),
        }
      : undefined,
  };
}

/** Monthly new stars as bars, cumulative stars as a line on a second axis. */
export function starHistory(el, points) {
  return mount(
    el,
    {
      legend: base.legend,
      xAxis: axis("category", { data: points.map((p) => p.month.slice(0, 7)) }),
      yAxis: [
        axis("value", { axisLabel: { color: AXIS_TEXT, formatter: shortNumber } }),
        axis("value", { splitLine: { show: false }, axisLabel: { color: AXIS_TEXT, formatter: shortNumber } }),
      ],
      series: [
        {
          type: "bar",
          name: "New stars per month",
          data: points.map((p) => p.stars),
          itemStyle: { color: "rgba(242, 179, 61, 0.34)", borderRadius: [2, 2, 0, 0] },
          barMaxWidth: 10,
        },
        {
          type: "line",
          name: "Total stars",
          yAxisIndex: 1,
          data: points.map((p) => p.total),
          showSymbol: false,
          lineStyle: { width: 2.4, color: STAR },
          itemStyle: { color: STAR },
        },
      ],
    },
    describeChart("stars", points)
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function heatmap(el, cells) {
  const max = Math.max(1, ...cells.map((c) => c[2]));
  return mount(
    el,
    {
      grid: { left: 4, right: 4, top: 4, bottom: 44, containLabel: true },
      tooltip: {
        ...base.tooltip,
        trigger: "item",
        formatter: (p) =>
          `${DAYS[p.value[1]]} ${String(p.value[0]).padStart(2, "0")}:00 UTC<br><b>${p.value[2].toLocaleString("en-US")}</b> contributions`,
      },
      xAxis: axis("category", { data: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0")) }),
      yAxis: axis("category", { data: DAYS, inverse: true }),
      visualMap: {
        min: 0,
        max,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        itemHeight: 160,
        itemWidth: 8,
        textStyle: { color: AXIS_TEXT },
        inRange: { color: ["#1b2530", "#2b4666", "#4a80bd", "#a3c9f5"] },
      },
      series: [{ type: "heatmap", data: cells, itemStyle: { borderColor: SURFACE, borderWidth: 3, borderRadius: 4 } }],
    },
    describeChart("heatmap", cells)
  );
}

export function donut(el, items) {
  return mount(
    el,
    {
      tooltip: {
        ...base.tooltip,
        trigger: "item",
        formatter: (p) => `${p.name}<br><b>${p.value.toLocaleString("en-US")}</b> (${p.percent}%)`,
      },
      legend: {
        ...base.legend,
        type: "scroll",
        orient: "vertical",
        left: "58%",
        top: "middle",
        icon: "rect",
        itemHeight: 8,
        itemWidth: 8,
      },
      series: [
        {
          type: "pie",
          radius: ["55%", "80%"],
          center: ["28%", "50%"],
          label: { show: false },
          itemStyle: { borderColor: SURFACE, borderWidth: 3 },
          data: items,
        },
      ],
    },
    describeChart("donut", items)
  );
}

/** Draws an arbitrary result set. Returns the plan so callers can drop the chart area when it is a table. */
export function autoChart(el, rows, meta, hint = {}) {
  const plan = planChart(rows, meta, hint);
  if (plan.kind !== "line" && plan.kind !== "bar") return plan;
  const data = rows.slice(0, plan.kind === "bar" ? 25 : 1000);
  const x = data.map((r) => String(r[plan.x]));
  const series = plan.ys.map((y) => ({ name: y, data: data.map((r) => Number(r[y])) }));
  if (plan.kind === "line") lineChart(el, { x, series, area: plan.ys.length === 1 });
  else {
    const horizontal = x.length > 6;
    if (horizontal) el.style.height = `${Math.max(300, x.length * 24 + 40)}px`; // one readable row per bar
    barChart(el, { x, series, horizontal });
  }
  return plan;
}
