import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './features/auth/AuthProvider';
import { AppRoutes } from './app/AppRoutes';
import { HideValuesProvider } from './ui/HideValuesProvider';
import '@fontsource-variable/plus-jakarta-sans';
import './ui/styles.css';
import './ui/theme.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } },
});

const root = createRoot(document.getElementById('root')!);

root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider onSignOut={() => queryClient.clear()}>
        <HideValuesProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </HideValuesProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
