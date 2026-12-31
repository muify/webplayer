import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertIcon, CheckCircleIcon, CloseIcon, InfoIcon } from '../components/Icons';
import { useT } from '../i18n';
import { cx } from '../utils';

export type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}

const TOAST_DURATION = 4200;

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      idRef.current += 1;
      const id = idRef.current;
      setToasts((current) => {
        const next = [...current, { id, message, tone }];
        // Keep the viewport tidy; drop the oldest toast when more than four stack up.
        for (const stale of next.slice(0, Math.max(0, next.length - 4))) {
          const timer = timersRef.current.get(stale.id);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            timersRef.current.delete(stale.id);
          }
        }
        return next.slice(-4);
      });
      const timer = window.setTimeout(() => dismiss(id), tone === 'error' ? TOAST_DURATION + 2000 : TOAST_DURATION);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" aria-live="polite" aria-atomic="false">
        {toasts.map((item) => (
          <div key={item.id} className={cx('toast', `toast--${item.tone}`)} role={item.tone === 'error' ? 'alert' : 'status'}>
            <span className="toast__icon" aria-hidden="true">
              {item.tone === 'success' ? (
                <CheckCircleIcon size={18} />
              ) : item.tone === 'error' ? (
                <AlertIcon size={18} />
              ) : (
                <InfoIcon size={18} />
              )}
            </span>
            <span className="toast__message">{item.message}</span>
            <button type="button" className="toast__close" onClick={() => dismiss(item.id)} aria-label={t('toast.dismiss')}>
              <CloseIcon size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
