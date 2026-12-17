import type { AdminStats } from "@shared/types";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { adminApi } from "@/lib/api";

// One data color everywhere (single-series charts), validated for both themes; see --viz-1 in index.css.
const DATA = "var(--viz-1)";

const fmtDay = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="text-3xl font-semibold tabular-nums">{value}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

/** Single-series trend: 2px line, ~10% area wash, recessive horizontal grid, crosshair tooltip. */
function TrendChart({
  title,
  description,
  data,
  dataKey,
  label,
}: {
  title: string;
  description: string;
  data: AdminStats["timeline"];
  dataKey: "picks" | "membersWithPicks";
  label: string;
}) {
  const config = { [dataKey]: { label, color: DATA } } satisfies ChartConfig;
  const last = data.at(-1)?.[dataKey] ?? 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {description} Now: <span className="font-medium text-foreground tabular-nums">{last}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-56 w-full">
          <AreaChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="date" tickFormatter={fmtDay} tickLine={false} axisLine={false} minTickGap={32} tickMargin={8} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
            <ChartTooltip cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }} content={<ChartTooltipContent labelFormatter={(v) => fmtDay(String(v))} indicator="line" />} />
            <Area
              dataKey={dataKey}
              type="linear"
              stroke={DATA}
              strokeWidth={2}
              fill={DATA}
              fillOpacity={0.1}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

/** "Which member picked how many": ranked horizontal bars, one hue, value at the tip. */
function PerMemberChart({ rows }: { rows: AdminStats["perMember"] }) {
  const data = rows.map((r) => ({ ...r, label: r.blocked ? `${r.name} (blocked)` : r.hidden ? `${r.name} (hidden)` : r.name }));
  const config = { picks: { label: "Picks", color: DATA } } satisfies ChartConfig;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Picks per member</CardTitle>
        <CardDescription>Current number of talks each member picked.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No members yet.</p>
        ) : (
          <ChartContainer config={config} className="aspect-auto w-full" style={{ height: rows.length * 32 + 16 }}>
            <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }} barSize={20}>
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={120} interval={0} />
              <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent hideLabel={false} indicator="line" />} />
              <Bar dataKey="picks" fill={DATA} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                <LabelList dataKey="picks" position="right" className="fill-foreground" fontSize={12} />
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminStatsPanel() {
  const [stats, setStats] = useState<AdminStats | null>(null);

  useEffect(() => {
    adminApi
      .stats()
      .then(setStats)
      .catch((err) => toast.error(err instanceof Error ? err.message : String(err)));
  }, []);

  if (!stats)
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    );

  const { kpis, timeline, perMember } = stats;
  const avg = kpis.withPicks ? (kpis.picks / kpis.withPicks).toFixed(1) : "0";
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Members" value={kpis.members.toLocaleString()} />
        <Stat label="Logged in" value={kpis.loggedIn.toLocaleString()} hint="at least once" />
        <Stat label="With picks" value={kpis.withPicks.toLocaleString()} />
        <Stat label="Total picks" value={kpis.picks.toLocaleString()} />
        <Stat label="Avg. picks" value={avg} hint="per member with picks" />
      </div>

      {timeline.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <TrendChart title="Total picks over time" description="All members' picks added up, per day." data={timeline} dataKey="picks" label="Picks" />
          <TrendChart
            title="Members with picks over time"
            description="Members with at least one pick, per day."
            data={timeline}
            dataKey="membersWithPicks"
            label="Members"
          />
        </div>
      )}

      <PerMemberChart rows={perMember} />
    </div>
  );
}
