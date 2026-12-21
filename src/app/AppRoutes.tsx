import { Navigate, Route, Routes } from 'react-router-dom';
import { LoginPage } from '../features/auth/LoginPage';
import { RequireAuth } from '../features/auth/RequireAuth';
import { SetupPage } from '../features/auth/SetupPage';
import { AccountPage } from '../features/accounts/AccountPage';
import { CardPage } from '../features/cards/CardPage';
import { EnvironmentPage } from '../features/environment/EnvironmentPage';
import { ConsolidatedPage } from '../features/consolidated/ConsolidatedPage';
import { GoalsPage } from '../features/goals/GoalsPage';
import { PlanningPage } from '../features/planning/PlanningPage';
import { AppLayout } from './AppLayout';
import { SettingsPage } from './SettingsPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/primeiro-acesso" element={<SetupPage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/pf" replace />} />
        <Route path="pf" element={<EnvironmentPage key="PF" environment="PF" />} />
        <Route path="pj" element={<EnvironmentPage key="PJ" environment="PJ" />} />
        <Route path="consolidado" element={<ConsolidatedPage />} />
        <Route path="planejamento" element={<PlanningPage />} />
        <Route path="metas" element={<GoalsPage />} />
        <Route path="conta/:id" element={<AccountPage />} />
        <Route path="cartao/:id" element={<CardPage />} />
        <Route path="configuracoes" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
