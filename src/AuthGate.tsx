import { useEffect, useState, type FormEvent } from 'react';
import {
  getParticipantPid,
  signInStudyAdmin,
  signInStudyParticipant,
  studyAuthError,
  type StudyUser,
} from './studyApi';
import './AuthGate.css';

export type AuthMode = 'participant' | 'admin';

export interface AuthGateProps {
  onAuthenticated: (user: StudyUser) => void | Promise<void>;
  initialMode?: AuthMode;
  mode?: AuthMode;
  /** Accepted for App compatibility; the top bar controls mode selection. */
  onModeChange?: (mode: AuthMode) => void;
}

export function AuthGate({ onAuthenticated, initialMode = 'participant', mode }: AuthGateProps) {
  const activeMode = mode ?? initialMode;
  const [prolificPid, setProlificPid] = useState(() => getParticipantPid());
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
  }, [activeMode]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const user = activeMode === 'participant'
        ? await signInStudyParticipant(prolificPid)
        : await signInStudyAdmin(username);
      await onAuthenticated(user);
    } catch (cause) {
      setError(studyAuthError(cause, activeMode));
    } finally {
      setBusy(false);
    }
  };

  return <section className="auth-gate" aria-label="Study account">
    <div className="auth-gate-card">
      <p className="auth-gate-kicker">{activeMode === 'participant' ? 'Study participant' : 'Admin access'}</p>
      <h1>{activeMode === 'participant' ? 'Continue your study' : 'Admin login'}</h1>
      <form className="auth-gate-form" onSubmit={(event) => void submit(event)}>
        {activeMode === 'participant' ? <label className="auth-field">
          <span>Prolific ID</span>
          <input type="text" name="prolificPid" value={prolificPid}
            onChange={(event) => setProlificPid(event.target.value)}
            autoComplete="off" autoCapitalize="none" spellCheck={false}
            minLength={24} maxLength={24} required disabled={busy}
            placeholder="24-character Prolific ID" />
        </label> :
          <label className="auth-field">
            <span>Admin username</span>
            <input type="text" name="username" value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username" autoCapitalize="none" spellCheck={false}
              minLength={3} maxLength={30} required disabled={busy}
              placeholder="Enter your admin username" />
          </label>
        }
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : activeMode === 'participant' ? 'Continue' : 'Log in as admin'}</button>
      </form>
      <p className="auth-gate-note">{activeMode === 'participant'
        ? 'Use the ID from Prolific to start or resume your saved study.'
        : 'Use your assigned admin username to open a preview.'}</p>
    </div>
  </section>;
}

export default AuthGate;
