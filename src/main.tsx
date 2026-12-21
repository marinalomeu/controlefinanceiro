import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { supabase } from './lib/supabase';
import { AuthProvider } from './features/auth/AuthProvider';
import { AppRoutes } from './app/AppRoutes';
import './ui/styles.css';

const root = createRoot(document.getElementById('root')!);

root.render(
  <StrictMode>
    {supabase ? (
      <AuthProvider client={supabase}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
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
