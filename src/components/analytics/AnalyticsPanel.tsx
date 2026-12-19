import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, BarChart3, Info } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/shared/EmptyState';
import { useBreakdown, useDailySeries, useEnsureAnalytics, useTraffic } from '@/hooks/useAnalytics';
import { useVideos } from '@/hooks/useChannels';
import {
  addDays, change, countryName, detectSurges, deviceLabel, formatDuration, sumWindow, topGrowthSource, trafficChanges, trafficLabel,
  windowRange, WINDOWS, type Change, type WindowDays,
} from '@/lib/analytics';
import { formatCount, formatDate, formatDateTime } from '@/lib/format';

type ChartMetric = 'views' | 'watchHours' | 'netSubscribers';
const CHART_METRICS: { id: ChartMetric; label: string }[] = [
  { id: 'views', label: 'Views' }, { id: 'watchHours', label: 'Watch time (hours)' }, { id: 'netSubscribers', label: 'Net subscribers' },
];
const tooltipStyle = { background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' };

function Delta({ c }: { c: Change }) {
  if (c.delta === 0 && c.pct === null) return <span className="text-xs text-muted-foreground">no change</span>;
  const up = c.delta > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="flex items-center gap-1 text-xs">
      <Icon className={`h-3.5 w-3.5 ${up ? 'text-primary' : 'text-destructive'}`} />
      <span className={up ? 'text-primary' : 'text-destructive'}>{c.pct === null ? 'new' : `${up ? '+' : ''}${c.pct.toFixed(1)}%`}</span>
      {c.lowVolume && <Badge variant="outline" className="text-[10px] px-1 py-0" title="Numbers this small fluctuate a lot">low volume</Badge>}
    </span>
  );
}

function Kpi({ label, value, c }: { label: string; value: string; c: Change }) {
  return (
    <Card><CardContent className="p-4 space-y-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold text-foreground">{value}</p>
      <Delta c={c} />
    </CardContent></Card>
  );
}

function BarList({ rows }: { rows: { label: string; views: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.views));
  const total = rows.reduce((a, r) => a + r.views, 0) || 1;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="text-sm">
          <div className="flex justify-between"><span className="text-foreground">{r.label}</span><span className="text-muted-foreground">{formatCount(r.views)} · {((r.views / total) * 100).toFixed(1)}%</span></div>
          <div className="h-1.5 bg-muted mt-1"><div className="h-full bg-primary" style={{ width: `${(r.views / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

interface Props { channelId: string; videoId?: string; analyticsAuthorized: boolean }

export function AnalyticsPanel({ channelId, videoId, analyticsAuthorized }: Props) {
  const vid = videoId ?? null;
  const [days, setDays] = useState<WindowDays>(28);
  const [metric, setMetric] = useState<ChartMetric>('views');

  const ensure = useEnsureAnalytics(channelId, vid, days, analyticsAuthorized);
  const daily = useDailySeries(channelId, vid);
  const traffic = useTraffic(channelId, vid, days);
  const countries = useBreakdown(vid ? undefined : channelId, 'country', days);
  const devices = useBreakdown(vid ? undefined : channelId, 'deviceType', days);
  const topVideos = useBreakdown(vid ? undefined : channelId, 'video', days);
  const { data: videos } = useVideos(vid ? undefined : channelId);

  const view = useMemo(() => {
    if (!daily.end || daily.rows.length === 0) return null;
    const cur = windowRange(daily.end, days);
    const prev = windowRange(addDays(cur.start, -1), days);
    const curRows = daily.rows.filter((r) => r.day >= cur.start && r.day <= cur.end);
    const prevRows = daily.rows.filter((r) => r.day >= prev.start && r.day <= prev.end);
    const pick = (r: (typeof daily.rows)[number]) => (metric === 'views' ? r.views : metric === 'watchHours' ? r.minutes / 60 : r.subsGained - r.subsLost);
    return {
      cur, prev, totals: sumWindow(daily.rows, cur.start, cur.end), prevTotals: sumWindow(daily.rows, prev.start, prev.end),
      series: curRows.map((r, i) => ({ day: r.day, current: Number(pick(r).toFixed(2)), previous: prevRows[i] ? Number(pick(prevRows[i]).toFixed(2)) : null })),
      surges: detectSurges(daily.rows).filter((s) => s.day >= cur.start),
      hasPrevData: prevRows.some((r) => r.views > 0),
    };
  }, [daily.rows, daily.end, days, metric]);

  const sourceChanges = useMemo(() => trafficChanges(traffic.data?.current ?? [], traffic.data?.previous ?? []), [traffic.data]);
  const growth = useMemo(() => topGrowthSource(sourceChanges), [sourceChanges]);
  const videoById = useMemo(() => new Map((videos ?? []).map((v) => [v.yt_video_id, v])), [videos]);

  if (!analyticsAuthorized) {
    return <EmptyState icon={BarChart3} title="Analytics permission not granted"
      description="Reconnect your channel from Settings and tick every permission on Google's screen to enable traffic and watch-time reports." />;
  }

  const loading = ensure.isPending || daily.isLoading;
  if (!view) {
    if (loading) return <Skeleton className="h-64 w-full" />;
    if (ensure.error) return <p role="alert" className="text-sm text-destructive">Could not load analytics: {ensure.error.message}</p>;
    return <EmptyState icon={BarChart3} title="No analytics data yet" description="YouTube returned no data for this period. New channels and videos can take a couple of days to appear." />;
  }

  const t = view.totals; const p = view.prevTotals;
  const dailyViews = view.series.map((s) => s.current);
  const nothingHappened = dailyViews.every((v) => v === 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label="Reporting period">
          {WINDOWS.map((w) => (
            <Button key={w} size="sm" variant={days === w ? 'default' : 'outline'} onClick={() => setDays(w)} aria-pressed={days === w}>Last {w} days</Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {formatDate(view.cur.start)} – {formatDate(view.cur.end)} vs {formatDate(view.prev.start)} – {formatDate(view.prev.end)}
        </p>
      </div>
      {ensure.error && <p role="alert" className="text-sm text-destructive">Some reports could not be refreshed: {ensure.error.message}</p>}

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <Kpi label="Views" value={formatCount(t.views)} c={change(t.views, p.views)} />
        <Kpi label="Watch time (hours)" value={formatCount(Math.round(t.watchHours))} c={change(t.watchHours, p.watchHours)} />
        <Kpi label="Avg. view duration" value={formatDuration(t.avgViewDuration)} c={change(t.avgViewDuration, p.avgViewDuration, 0)} />
        <Kpi label="Net subscribers" value={`${t.netSubscribers > 0 ? '+' : ''}${formatCount(t.netSubscribers)}`} c={change(t.netSubscribers, p.netSubscribers, 10)} />
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div><CardTitle className="text-base">Performance over time</CardTitle><CardDescription>Solid line: this period. Dashed: the previous period, aligned day by day.</CardDescription></div>
          <div className="flex gap-1 flex-wrap justify-end">
            {CHART_METRICS.map((m) => <Button key={m.id} size="sm" variant={metric === m.id ? 'secondary' : 'ghost'} onClick={() => setMetric(m.id)}>{m.label}</Button>)}
          </div>
        </CardHeader>
        <CardContent>
          {nothingHappened && metric === 'views' ? <p className="text-sm text-muted-foreground py-8 text-center">No views recorded in this period.</p> : (
            <div className="h-64" role="img" aria-label={`${metric} per day, this period versus the previous period`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={view.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} tickFormatter={(d: string) => d.slice(5)} minTickGap={24} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} width={44} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend />
                  <Line type="monotone" dataKey="current" name="This period" stroke="hsl(var(--primary))" dot={false} strokeWidth={2} />
                  {view.hasPrevData && <Line type="monotone" dataKey="previous" name="Previous period" stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" dot={false} />}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Notable changes</CardTitle><CardDescription>Observations from the numbers. They describe what changed, not why.</CardDescription></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {view.surges.length === 0 && !growth && <p className="text-muted-foreground">No unusual changes detected in this period.</p>}
          {view.surges.map((s) => (
            <p key={s.day} className="text-foreground">
              Views rose sharply on <strong>{formatDate(s.day)}</strong>: {formatCount(s.views)} views against a typical {formatCount(Math.round(s.baselineMean))} per day over the previous two weeks
              {Number.isFinite(s.ratio) ? ` (${s.ratio.toFixed(1)}×)` : ''}.
            </p>
          ))}
          {growth && (
            <p className="text-foreground">
              <strong>{trafficLabel(growth.source)}</strong> added the most views versus the previous period (+{formatCount(growth.delta)}, {(growth.shareOfGrowth * 100).toFixed(0)}% of all growth across sources).
            </p>
          )}
          {change(t.views, p.views).lowVolume && <p className="text-muted-foreground flex gap-2"><Info className="h-4 w-4 shrink-0 mt-0.5" />Totals are small, so percentage changes can look dramatic without meaning much.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Where viewers come from</CardTitle><CardDescription>Traffic sources, this period vs the previous period</CardDescription></CardHeader>
        <CardContent>
          {traffic.isLoading ? <Skeleton className="h-48 w-full" /> : sourceChanges.length === 0 ? (
            <p className="text-sm text-muted-foreground">No traffic-source data for this period.</p>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="h-64" role="img" aria-label="Views by traffic source">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sourceChanges.slice(0, 8).map((s) => ({ name: trafficLabel(s.source), current: s.current, previous: s.previous }))} layout="vertical" margin={{ left: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={11} />
                    <YAxis type="category" dataKey="name" width={120} stroke="hsl(var(--muted-foreground))" fontSize={11} />
                    <Tooltip contentStyle={tooltipStyle} /><Legend />
                    <Bar dataKey="current" name="This period" fill="hsl(var(--primary))" />
                    <Bar dataKey="previous" name="Previous period" fill="hsl(var(--muted-foreground))" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">Source</th><th className="font-medium text-right">Views</th><th className="font-medium text-right">Change</th></tr></thead>
                <tbody>
                  {sourceChanges.map((s) => (
                    <tr key={s.source} className="border-t border-border">
                      <td className="py-1.5 text-foreground">{trafficLabel(s.source)}</td>
                      <td className="text-right">{formatCount(s.current)}</td>
                      <td className="text-right"><Delta c={change(s.current, s.previous)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {!vid && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardHeader><CardTitle className="text-base">Top countries</CardTitle></CardHeader><CardContent>
              {countries.data && countries.data.length > 0 ? <BarList rows={countries.data.slice(0, 8).map((r) => ({ label: countryName(r.key), views: r.views }))} /> : <p className="text-sm text-muted-foreground">No geographic data for this period.</p>}
            </CardContent></Card>
            <Card><CardHeader><CardTitle className="text-base">Devices</CardTitle></CardHeader><CardContent>
              {devices.data && devices.data.length > 0 ? <BarList rows={devices.data.map((r) => ({ label: deviceLabel(r.key), views: r.views }))} /> : <p className="text-sm text-muted-foreground">No device data for this period.</p>}
            </CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Top videos this period</CardTitle></CardHeader>
            <CardContent>
              {topVideos.data && topVideos.data.length > 0 ? (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">Video</th><th className="font-medium text-right">Views</th><th className="font-medium text-right">Watch hrs</th><th className="font-medium text-right">Subs</th></tr></thead>
                  <tbody>
                    {topVideos.data.slice(0, 10).map((r) => {
                      const v = videoById.get(r.key);
                      return (
                        <tr key={r.key} className="border-t border-border">
                          <td className="py-1.5 pr-3 max-w-[22rem] truncate">{v ? <Link className="text-foreground hover:text-primary" to={`/videos/${v.id}`}>{v.title}</Link> : <span className="text-muted-foreground">Video {r.key}</span>}</td>
                          <td className="text-right">{formatCount(r.views)}</td><td className="text-right">{formatCount(Math.round(r.minutes / 60))}</td><td className="text-right">{formatCount(r.subs)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : <p className="text-sm text-muted-foreground">No per-video data for this period.</p>}
            </CardContent>
          </Card>
        </>
      )}

      <p className="text-xs text-muted-foreground flex gap-2">
        <Info className="h-4 w-4 shrink-0" />
        Source: YouTube Analytics API, last fetched {formatDateTime(daily.fetchedAt)}. Daily data, not real-time. The most recent days can still be revised by YouTube, and
        impressions and click-through rate are not provided by this API.
      </p>
    </div>
  );
}
