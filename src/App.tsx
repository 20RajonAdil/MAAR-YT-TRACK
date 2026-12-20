import { useEffect } from 'react';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from '@/hooks/useAuth';
import { ThemeProvider } from '@/hooks/useTheme';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Videos from './pages/Videos';
import Settings from './pages/Settings';
import Analytics from './pages/Analytics';
import Keywords from './pages/Keywords';
import UploadTimes from './pages/UploadTimes';
import Health from './pages/Health';
import Recommendations from './pages/Recommendations';
import Assistant from './pages/Assistant';
import Reports from './pages/Reports';
import VideoDetail from './pages/VideoDetail';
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
                <Route path="/keywords" element={<Keywords />} />
                <Route path="/upload-times" element={<UploadTimes />} />
                <Route path="/health" element={<Health />} />
                <Route path="/recommendations" element={<Recommendations />} />
                <Route path="/assistant" element={<Assistant />} />
                <Route path="/reports" element={<Reports />} />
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
