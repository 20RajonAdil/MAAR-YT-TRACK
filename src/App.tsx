import { useEffect } from 'react';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Bot, Clock, FileText, HeartPulse, Lightbulb, Search } from 'lucide-react';
import { AuthProvider } from '@/hooks/useAuth';
import { ThemeProvider } from '@/hooks/useTheme';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Videos from './pages/Videos';
import Settings from './pages/Settings';
import Analytics from './pages/Analytics';
import VideoDetail from './pages/VideoDetail';
import ComingSoon from './pages/ComingSoon';
import NotFound from './pages/NotFound';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 1 } } });

const App = () => {
  useEffect(() => {
    if (!localStorage.getItem('theme')) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    }
  }, []);

  return (
    <ThemeProvider defaultTheme="dark" storageKey="theme">
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider>
            <Sonner />
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/videos" element={<Videos />} />
                <Route path="/analytics" element={<Analytics />} />
                <Route path="/videos/:videoId" element={<VideoDetail />} />
                <Route path="/keywords" element={<ComingSoon title="Keywords" description="YouTube keyword research and opportunity scoring" icon={Search} stage="Stage 4" />} />
                <Route path="/upload-times" element={<ComingSoon title="Upload Times" description="Recommended publishing windows from your own history" icon={Clock} stage="Stage 4" />} />
                <Route path="/health" element={<ComingSoon title="Video Health" description="Automated anomaly detection and checks" icon={HeartPulse} stage="Stage 4" />} />
                <Route path="/recommendations" element={<ComingSoon title="Recommendations" description="Prioritised next steps with evidence" icon={Lightbulb} stage="Stage 4" />} />
                <Route path="/assistant" element={<ComingSoon title="Assistant" description="Ask questions answered from your own data" icon={Bot} stage="Stage 5" />} />
                <Route path="/reports" element={<ComingSoon title="Reports" description="Weekly channel reports" icon={FileText} stage="Stage 5" />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </BrowserRouter>
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
};

export default App;
