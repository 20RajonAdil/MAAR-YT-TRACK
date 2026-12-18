import {
  LayoutDashboard, Video, Search, BarChart3, Clock, HeartPulse, Lightbulb,
  Bot, FileText, Settings, LogOut, Activity,
} from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useAuth } from '@/hooks/useAuth';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
} from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

interface NavItem { title: string; url: string; icon: React.ComponentType<{ className?: string }> }

const mainNav: NavItem[] = [
  { title: 'Dashboard', url: '/dashboard', icon: LayoutDashboard },
  { title: 'My Videos', url: '/videos', icon: Video },
  { title: 'Analytics', url: '/analytics', icon: BarChart3 },
  { title: 'Keywords', url: '/keywords', icon: Search },
];
const intelligenceNav: NavItem[] = [
  { title: 'Upload Times', url: '/upload-times', icon: Clock },
  { title: 'Video Health', url: '/health', icon: HeartPulse },
  { title: 'Recommendations', url: '/recommendations', icon: Lightbulb },
  { title: 'Assistant', url: '/assistant', icon: Bot },
  { title: 'Reports', url: '/reports', icon: FileText },
];

function NavGroup({ label, items }: { label: string; items: NavItem[] }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="text-xs font-medium text-muted-foreground px-5">{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-0">
          {items.map((item) => (
            <SidebarMenuItem key={item.url} className="border-b border-sidebar-border m-0 p-0">
              <SidebarMenuButton asChild className="h-10 m-0 p-0">
                <NavLink
                  to={item.url}
                  className="flex items-center justify-start gap-3 px-5 h-10 w-full rounded-none text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-all duration-200"
                  activeClassName="bg-sidebar-accent text-primary font-medium"
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  <span>{item.title}</span>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function AppSidebar() {
  const { profile, user, signOut } = useAuth();
  const displayName = profile?.display_name || profile?.email || user?.email || 'Creator';

  return (
    <Sidebar className="bg-sidebar-background">
      <SidebarHeader className="h-14 px-4 flex items-center justify-start border-b border-sidebar-border w-full">
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-lg bg-primary/10">
            <Activity className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="font-semibold text-sidebar-foreground leading-tight">MAAR YT Track</h1>
            <p className="text-xs text-muted-foreground leading-tight">Creator intelligence</p>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="px-0">
        <NavGroup label="Channel" items={mainNav} />
        <NavGroup label="Intelligence" items={intelligenceNav} />
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-0">
        <SidebarMenu className="gap-0">
          <SidebarMenuItem className="m-0 p-0">
            <SidebarMenuButton asChild className="h-10 m-0 p-0">
              <NavLink
                to="/settings"
                className="flex items-center gap-3 px-5 h-10 w-full rounded-none text-sidebar-foreground hover:bg-sidebar-accent"
                activeClassName="bg-sidebar-accent text-primary font-medium"
              >
                <Settings className="h-4 w-4" /><span>Settings</span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="flex items-center gap-3 px-4 py-3 border-t border-sidebar-border">
          <Avatar className="h-8 w-8">
            {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt="" />}
            <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
          </Avatar>
          <p className="text-sm text-sidebar-foreground truncate flex-1" title={displayName}>{displayName}</p>
          <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label="Sign out">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
