'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { useSettings } from '@/components/providers/SettingsProvider';
import { useAuth } from '@/lib/auth';
import { setSessionToken } from '@/lib/session-token';
import { normalizeSessionTimeout } from '@/lib/session-timeout';
import { BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles';

export function SessionMonitor() {
  const router = useRouter();
  const pathname = usePathname();
  const { settings, loading } = useSettings();
  const { user, logout } = useAuth();
  const [showWarning, setShowWarning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const terminationHandled = useRef(false);

  // Cada novo login deve poder exibir o aviso de sessão encerrada uma vez.
  useEffect(() => {
    if (user) terminationHandled.current = false;
  }, [user]);

  // Avoid running on login page
  const isLoginPage = pathname === '/login';

  const checkSession = useCallback(() => {
    if (isLoginPage || loading || !user) return;

    const { enabled, seconds, warningSeconds } = normalizeSessionTimeout(settings.session_timeout);

    if (!enabled) {
      setShowWarning(false);
      return;
    }

    const lastActivity = parseInt(localStorage.getItem('session_last_activity') || Date.now().toString(), 10);

    const now = Date.now();
    const idleTime = now - lastActivity;
    const timeoutMs = seconds * 1000;
    const warningMs = warningSeconds * 1000;

    // If idle time exceeds timeout, logout
    if (idleTime >= timeoutMs) {
      localStorage.removeItem('session_last_activity');
      logout(); // This will call the API to set logout_at and redirect
      return;
    }

    // If idle time is within the warning period (0 desativa o aviso)
    if (warningMs > 0 && idleTime >= timeoutMs - warningMs) {
      setShowWarning(true);
      setTimeLeft(Math.ceil((timeoutMs - idleTime) / 1000));
    } else {
      setShowWarning(false);
    }
  }, [isLoginPage, loading, user, settings.session_timeout, logout]);

  const updateActivity = useCallback(() => {
    if (isLoginPage) return;
    
    // Don't auto-update if warning is showing - force user to click "Continuar"
    if (showWarning) return;

    localStorage.setItem('session_last_activity', Date.now().toString());
  }, [isLoginPage, showWarning]);

  // Heartbeat logic
  useEffect(() => {
    if (isLoginPage || !user) return;

    const sendHeartbeat = async () => {
      try {
        // O identificador da sessão está apenas no cookie httpOnly.
        const res = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'heartbeat' })
        });

        if (res.status === 401) {
          if (terminationHandled.current) return;
          terminationHandled.current = true;
          alert('Sua sessão foi encerrada: a aba foi fechada, houve novo login ou um administrador encerrou o acesso.');
          await logout();
          return;
        }

        if (res.ok) {
          // O heartbeat renova o token de sessão antes de ele vencer.
          // Ele NÃO conta como atividade do usuário: regravar
          // session_last_activity aqui zerava o contador de inatividade
          // a cada 20 s e impedia o encerramento automático.
          const data = await res.json().catch(() => null);
          if (data?.token) setSessionToken(data.token);
          sessionStorage.setItem('inovejuris_browser_session_open', '1');
        }
      } catch (error) {
        console.error('Falha ao atualizar a sessão:', error);
      }
    };

    // Heartbeat a cada 20s: o servidor tolera 20 min sem sinal antes de expirar.
    const interval = setInterval(sendHeartbeat, 20 * 1000);

    // Send initial heartbeat after 5 seconds
    const initialTimeout = setTimeout(sendHeartbeat, 5 * 1000);

    return () => {
      clearInterval(interval);
      clearTimeout(initialTimeout);
    };
  }, [user, logout, isLoginPage]);

  // O aviso de fechamento (close_session via sendBeacon) foi removido em
  // 07/12/2026. O cookie de sessão é compartilhado por TODAS as abas do
  // navegador: fechar uma aba encerrava a sessão das demais, e reloads em
  // alguns navegadores também disparavam o beacon. A sessão agora termina por
  // inatividade (timeout configurado), logout explícito, novo login no mesmo
  // ambiente, encerramento administrativo ou pelo limite absoluto de 12 h.

  useEffect(() => {
    if (isLoginPage) return;

    // Initialize last activity
    if (!localStorage.getItem('session_last_activity')) {
      localStorage.setItem('session_last_activity', Date.now().toString());
    }

    // Check session every second
    const intervalId = setInterval(checkSession, 1000);

    // Navegadores suspendem/throttlam timers em abas em segundo plano. Ao
    // voltar para a aba, reavalia imediatamente para não deixar a sessão
    // ociosa aberta além do prazo configurado.
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkSession();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', checkSession);

    // Activity listeners - added mousemove and scroll back
    const events = ['mousedown', 'keydown', 'touchstart', 'click', 'mousemove', 'scroll'];
    events.forEach(event => {
      window.addEventListener(event, updateActivity, { passive: true });
    });

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', checkSession);
      events.forEach(event => {
        window.removeEventListener(event, updateActivity);
      });
    };
  }, [checkSession, updateActivity, isLoginPage]);

  // Keep session alive manually
  const handleContinueSession = () => {
    localStorage.setItem('session_last_activity', Date.now().toString());
    setShowWarning(false);
  };

  if (!showWarning) return null;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 m-4 animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-amber-100 mb-4 mx-auto">
          <AlertTriangle className="h-6 w-6 text-amber-600" />
        </div>
        <h2 className="text-xl font-semibold text-center text-slate-900 mb-2">
          Sessão Expirando
        </h2>
        <p className="text-center text-slate-600 mb-6">
          Por motivos de segurança, sua sessão será encerrada em{' '}
          <span className="font-bold text-slate-900">
            {minutes}:{seconds.toString().padStart(2, '0')}
          </span>{' '}
          devido à inatividade.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            onClick={() => logout()}
            className={BTN_SECONDARY}
          >
            Sair Agora
          </button>
          <button
            onClick={handleContinueSession}
            className={BTN_PRIMARY_FOOTER}
          >
            Continuar Conectado
          </button>
        </div>
      </div>
    </div>
  );
}
