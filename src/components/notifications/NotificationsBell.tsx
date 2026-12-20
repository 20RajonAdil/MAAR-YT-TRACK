import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMarkRead, useNotifications } from '@/hooks/useNotifications';
import { formatDateTime } from '@/lib/format';

const DOT = { warning: 'bg-destructive', opportunity: 'bg-primary', info: 'bg-muted-foreground' } as const;

export function NotificationsBell() {
  const { data } = useNotifications();
  const mark = useMarkRead();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const unread = (data ?? []).filter((n) => !n.read_at).length;

  const openItem = (n: NonNullable<typeof data>[number]) => {
    if (!n.read_at) mark.mutate([n.id]);
    const href = (n.data as { href?: string } | null)?.href;
    setOpen(false);
    if (href) nav(href);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative text-muted-foreground hover:text-foreground" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell className="h-4 w-4" />
          {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] flex items-center justify-center">{unread > 9 ? '9+' : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border">
          <p className="text-sm font-medium text-foreground">Notifications</p>
          {unread > 0 && <button className="text-xs text-primary hover:underline" onClick={() => mark.mutate('all')}>Mark all as read</button>}
        </div>
        <ul className="max-h-96 overflow-y-auto divide-y divide-border">
          {(data ?? []).length === 0 && <li className="p-4 text-sm text-muted-foreground">Nothing yet. Important changes and new opportunities will appear here.</li>}
          {(data ?? []).map((n) => (
            <li key={n.id}>
              <button onClick={() => openItem(n)} className="w-full text-left px-3 py-2 hover:bg-muted/50 flex gap-2">
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${n.read_at ? 'bg-transparent border border-border' : DOT[n.severity]}`} />
                <span className="min-w-0">
                  <span className={`block text-sm ${n.read_at ? 'text-muted-foreground' : 'text-foreground font-medium'}`}>{n.title}</span>
                  {n.body && <span className="block text-xs text-muted-foreground line-clamp-2">{n.body}</span>}
                  <span className="block text-[11px] text-muted-foreground mt-0.5">{formatDateTime(n.created_at)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
