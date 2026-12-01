import { useEffect, useState, type FormEvent } from 'react';
import {
  changeStudyPassword,
  signInStudyAccount,
  signUpStudyAccount,
  studyAuthError,
  type StudyUser,
} from './studyApi';
import './AuthGate.css';

export type AuthMode = 'login' | 'register';

export interface AuthGateProps {
  onAuthenticated: (user: StudyUser) => void | Promise<void>;
  initialMode?: AuthMode;
  mode?: AuthMode;
  onModeChange?: (mode: AuthMode) => void;
}

export function AuthGate({ onAuthenticated, initialMode = 'login', mode, onModeChange }: AuthGateProps) {
  const [localMode, setLocalMode] = useState<AuthMode>(initialMode);
  const activeMode = mode ?? localMode;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLocalMode(initialMode);
    setError('');
  }, [initialMode]);

  const selectMode = (nextMode: AuthMode) => {
    if (busy) return;
    setLocalMode(nextMode);
    onModeChange?.(nextMode);
    setPassword('');
    setConfirmation('');
    setError('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (activeMode === 'register' && password !== confirmation) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const user = activeMode === 'register'
        ? await signUpStudyAccount(username, password)
        : await signInStudyAccount(username, password);
      setPassword('');
      setConfirmation('');
      await onAuthenticated(user);
    } catch (cause) {
      setError(studyAuthError(cause, activeMode === 'register' ? 'signup' : 'login'));
    } finally {
      setBusy(false);
    }
  };

  return <section className="auth-gate" aria-label="Study account">
    <div className="auth-gate-card">
      <p className="auth-gate-kicker">Your study account</p>
      <h1>{activeMode === 'register' ? 'Create your account' : 'Welcome back'}</h1>
      <div className="auth-mode-switch" role="group" aria-label="Account action">
        <button type="button" className={activeMode === 'login' ? 'active' : ''} aria-pressed={activeMode === 'login'} disabled={busy} onClick={() => selectMode('login')}>Log in</button>
        <button type="button" className={activeMode === 'register' ? 'active' : ''} aria-pressed={activeMode === 'register'} disabled={busy} onClick={() => selectMode('register')}>Create account</button>
      </div>
      <form className="auth-gate-form" onSubmit={(event) => void submit(event)}>
        <label className="auth-field">
          <span>Username</span>
          <input
            type="text"
            name="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={30}
            required
            disabled={busy}
            placeholder={activeMode === 'register' ? 'Choose a username' : 'Enter your username'}
          />
        </label>
        {activeMode === 'register' && <p className="auth-field-note">3–30 letters, numbers, underscores, or hyphens; start with a letter. Names beginning with eudia- are reserved.</p>}
        <label className="auth-field">
          <span>Password</span>
          <input
            type="password"
            name="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={activeMode === 'register' ? 'new-password' : 'current-password'}
            minLength={activeMode === 'register' ? 8 : undefined}
            maxLength={128}
            required
            disabled={busy}
            placeholder={activeMode === 'register' ? 'At least 8 characters' : 'Enter your password'}
          />
        </label>
        {activeMode === 'register' && <label className="auth-field">
          <span>Confirm password</span>
          <input
            type="password"
            name="confirm-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            disabled={busy}
            placeholder="Enter your password again"
          />
        </label>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : activeMode === 'register' ? 'Create account' : 'Log in'}</button>
      </form>
      <p className="auth-recovery-note">Keep your username and password. Self-service password reset is unavailable.</p>
    </div>
  </section>;
}

export interface ChangePasswordFormProps {
  onChanged?: () => void | Promise<void>;
  onCancel?: () => void;
}

export function ChangePasswordForm({ onChanged, onCancel }: ChangePasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (nextPassword !== confirmation) {
      setSaved(false);
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await changeStudyPassword(currentPassword, nextPassword);
      setCurrentPassword('');
      setNextPassword('');
      setConfirmation('');
      setSaved(true);
      await onChanged?.();
    } catch (cause) {
      setError(studyAuthError(cause, 'change'));
    } finally {
      setBusy(false);
    }
  };

  return <form className="auth-password-form" onSubmit={(event) => void submit(event)}>
    <h3>Change password</h3>
    <label className="auth-field"><span>Current password</span><input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required disabled={busy} /></label>
    <label className="auth-field"><span>New password</span><input type="password" autoComplete="new-password" value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} minLength={8} maxLength={128} required disabled={busy} /></label>
    <label className="auth-field"><span>Confirm new password</span><input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} maxLength={128} required disabled={busy} /></label>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {saved && <p className="auth-success" role="status">Password changed.</p>}
    <div className="auth-password-actions">
      <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      {onCancel && <button className="auth-cancel" type="button" disabled={busy} onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}

export default AuthGate;
