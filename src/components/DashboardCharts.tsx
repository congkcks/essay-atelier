import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
export function HistoryChart({ data }: { data: { date: string; overallBand: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
          tickFormatter={(date) =>
            new Intl.DateTimeFormat("vi-VN", {
              day: "numeric",
              month: "numeric",
            }).format(new Date(date))
          }
        />
        <YAxis
          domain={[0, 9]}
          ticks={[0, 3, 5, 6, 7, 8, 9]}
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
        />
        <Tooltip
          contentStyle={{
            background: "var(--paper)",
            borderColor: "var(--border)",
            color: "var(--foreground)",
          }}
        />
        <Line
          type="monotone"
          dataKey="overallBand"
          name="Band ước lượng"
          stroke="var(--chart-1)"
          strokeWidth={2.5}
          dot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
export function CriteriaChart({ data }: { data: { name: string; score: number | null }[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
        <YAxis domain={[0, 9]} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
        <Tooltip
          contentStyle={{
            background: "var(--paper)",
            borderColor: "var(--border)",
            color: "var(--foreground)",
          }}
        />
        <Bar dataKey="score" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
