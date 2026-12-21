import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { supabase } from './lib/supabase';
import { AuthProvider } from './features/auth/AuthProvider';
import { AppRoutes } from './app/AppRoutes';
import { HideValuesProvider } from './ui/HideValuesProvider';
import './ui/styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } },
});

const root = createRoot(document.getElementById('root')!);

root.render(
  <StrictMode>
    {supabase ? (
      <QueryClientProvider client={queryClient}>
        <AuthProvider client={supabase} onSignOut={() => queryClient.clear()}>
          <HideValuesProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </HideValuesProvider>
        </AuthProvider>
      </QueryClientProvider>
    ) : (
      <main className="auth-page">
        <div className="card auth-card" role="alert">
          <h1>Configuração ausente</h1>
          <p className="muted">
            Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (veja .env.example).
          </p>
        </div>
      </main>
    )}
  </StrictMode>,
);
