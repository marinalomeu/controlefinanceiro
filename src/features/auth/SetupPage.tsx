import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Field } from '../../ui/Field';
import { BrandMark } from '../../ui/BrandMark';

/**
 * Primeiro acesso: cria a única usuária do sistema. Só funciona com o código de configuração
 * (BOOTSTRAP_SECRET do Worker) e enquanto não existe usuária; depois o servidor recusa.
 */
export function SetupPage() {
  const { session, setup } = useAuth();
  const [secret, setSecret] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (session) return <Navigate to="/" replace />;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 12) return setError('A senha precisa ter pelo menos 12 caracteres.');
    if (password !== confirm) return setError('As senhas não conferem.');
    setSubmitting(true);
    const result = await setup(secret.trim(), email.trim(), password);
    setSubmitting(false);
    if (!result.ok) setError(result.message);
  }

  return (
    <main className="auth-page">
      <form className="card auth-card" onSubmit={handleSubmit} noValidate>
        <BrandMark size={24} />
        <h1>Primeiro acesso</h1>
        <p className="muted">Defina o e-mail e a senha de entrada. Isso é feito uma única vez.</p>
        <Field label="Código de configuração">
          {(id) => (
            <input
              id={id}
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          )}
        </Field>
        <Field label="E-mail">
          {(id) => (
            <input
              id={id}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label="Senha (mínimo 12 caracteres)">
          {(id) => (
            <input
              id={id}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Field label="Confirme a senha">
          {(id) => (
            <input
              id={id}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <button
          className="button primary"
          type="submit"
          disabled={submitting || !secret || !email || !password || !confirm}
        >
          {submitting ? 'Salvando…' : 'Criar acesso'}
        </button>
      </form>
    </main>
  );
}
