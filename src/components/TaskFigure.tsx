import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TaskFigureData } from "@/lib/api";
import { Badge } from "@/components/ui/badge";

const CHART_COLORS = [
  "oklch(0.27 0.075 262)",
  "oklch(0.56 0.15 35)",
  "oklch(0.52 0.09 160)",
  "oklch(0.65 0.1 80)",
];

export function TaskFigure({ figure, topic }: { figure: TaskFigureData; topic: string }) {
  if (figure.image_path) {
    return (
      <div className="space-y-3 rounded-lg border bg-paper p-4">
        <img
          src={figure.image_path}
          alt={figure.description || topic}
          className="max-h-80 w-full rounded border object-contain bg-white"
          loading="lazy"
        />
        {figure.description && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground hover:underline">
              Xem mô tả số liệu biểu đồ (Accessibility)
            </summary>
            <p className="mt-2 leading-relaxed">{figure.description}</p>
            {Array.isArray(figure.labels) && Array.isArray(figure.series) && figure.series.length > 0 && (
              <div className="mt-2 overflow-x-auto rounded border bg-background p-2">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead>
                    <tr className="border-b hairline">
                      <th className="py-1 pr-3">Series</th>
                      {figure.labels.map((lbl) => (
                        <th key={lbl} className="px-2 py-1 text-right">
                          {lbl}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {figure.series.map((s) => (
                      <tr key={s.name} className="border-b hairline last:border-0">
                        <td className="py-1 pr-3 font-sans font-medium">{s.name}</td>
                        {s.values.map((v, i) => (
                          <td key={i} className="px-2 py-1 text-right">
                            {v}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </details>
        )}
      </div>
    );
  }

  if (figure.kind === "process" && Array.isArray(figure.steps)) {
    return (
      <div className="rounded-lg border bg-paper p-4">
        <p className="eyebrow mb-3">Sơ đồ quy trình ({figure.steps.length} bước)</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {figure.steps.map((step, i) => (
            <div
              key={i}
              className="flex items-start gap-2.5 rounded-md border bg-background/70 px-3 py-2 text-sm"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-mono font-semibold text-primary-foreground">
                {i + 1}
              </span>
              <span className="leading-snug">{step}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const labels = figure.labels ?? [];
  const series = figure.series ?? [];

  if (figure.kind === "table" && labels.length > 0 && series.length > 0) {
    return (
      <div className="overflow-x-auto rounded-lg border bg-paper p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="eyebrow">Bảng số liệu</span>
          {figure.unit && (
            <Badge variant="outline" className="font-mono text-[11px]">
              Đơn vị: {figure.unit}
            </Badge>
          )}
        </div>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b hairline text-xs text-muted-foreground">
              <th className="py-2 pr-4 font-semibold">Hạng mục</th>
              {labels.map((lbl) => (
                <th key={lbl} className="px-3 py-2 font-mono font-semibold text-right">
                  {lbl}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.name} className="border-b hairline last:border-0">
                <td className="py-2 pr-4 font-medium">{s.name}</td>
                {s.values.map((v, i) => (
                  <td key={i} className="px-3 py-2 text-right font-mono">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (figure.kind === "pie" && labels.length > 0 && series.length > 0) {
    return (
      <div className="rounded-lg border bg-paper p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="eyebrow">Biểu đồ tròn ({figure.unit || "%"})</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {labels.map((lbl, idx) => {
            const pieData = series.map((s) => ({
              name: s.name,
              value: s.values[idx] ?? 0,
            }));
            return (
              <div key={lbl} className="rounded-md border bg-background/50 p-2">
                <p className="mb-1 text-center font-mono text-xs font-semibold text-foreground">
                  {lbl}
                </p>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={56}
                        label={({ value }) => `${value}%`}
                      >
                        {pieData.map((_, cIdx) => (
                          <Cell key={cIdx} fill={CHART_COLORS[cIdx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (labels.length > 0 && series.length > 0) {
    const chartData = labels.map((lbl, idx) => {
      const point: Record<string, string | number> = { label: lbl };
      for (const s of series) {
        point[s.name] = s.values[idx] ?? 0;
      }
      return point;
    });

    return (
      <div className="rounded-lg border bg-paper p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="eyebrow">{figure.kind === "bar" ? "Biểu đồ cột" : "Biểu đồ đường"}</span>
          {figure.unit && (
            <Badge variant="outline" className="font-mono text-[11px]">
              {figure.unit}
            </Badge>
          )}
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {figure.kind === "bar" ? (
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {series.map((s, idx) => (
                  <Bar
                    key={s.name}
                    dataKey={s.name}
                    fill={CHART_COLORS[idx % CHART_COLORS.length]}
                    radius={[3, 3, 0, 0]}
                  />
                ))}
              </BarChart>
            ) : (
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {series.map((s, idx) => (
                  <Line
                    key={s.name}
                    type="monotone"
                    dataKey={s.name}
                    stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  return null;
}
