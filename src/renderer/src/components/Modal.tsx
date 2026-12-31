import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './Icons';
import { cx } from '../utils';
import { useT } from '../i18n';

interface ModalProps {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Accessible modal built on the native <dialog> element (top layer, inert
 * background, focus trap and Escape handling come from the platform).
 */
export function Modal({ title, description, onClose, children, footer, size = 'md', className }: ModalProps) {
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]');
    const fallback =
      dialog.querySelector<HTMLElement>('.modal__body button:not([disabled]), .modal__body input:not([disabled]), .modal__body textarea:not([disabled])') ??
      dialog.querySelector<HTMLElement>('.modal__close');
    (preferred ?? fallback)?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog && dialog.open) {
        try {
          dialog.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onCloseRef.current();
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    // Clicks on the ::backdrop are dispatched to the <dialog> element itself.
    if (event.target === event.currentTarget) onCloseRef.current();
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      className={cx('modal', `modal--${size}`, className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
    >
      <div className="modal__surface">
        <header className="modal__header">
          <div className="modal__heading">
            <h2 id={titleId} className="modal__title">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="modal__description">
                {description}
              </p>
            ) : null}
          </div>
          <button type="button" className="icon-btn modal__close" onClick={() => onCloseRef.current()} aria-label={t('modal.closeDialog')} title={t('common.close')}>
            <CloseIcon size={20} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer ? <footer className="modal__footer">{footer}</footer> : null}
      </div>
    </dialog>,
    document.body
  );
}
