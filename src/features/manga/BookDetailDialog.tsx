import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useTranslation } from "../../hooks/useTranslation";

export function BookDetailDialog({ title, subtitle, action, variant, children, onClose, initialFocus, busy = false }: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  variant?: "cover" | "compact";
  initialFocus?: RefObject<HTMLElement>;
  busy?: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dismiss = () => { if (!busy) onClose(); };
  const focus = useModalFocus(true, dismiss, initialFocus);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = focus.ref.current;
    if (!dialog) return;
    const observer = new MutationObserver(() => {
      // Resetting a cover or finishing a tracker edit can remove the focused control.
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (document.activeElement === document.body && dialogs[dialogs.length - 1] === dialog) {
        closeButton.current?.focus({ preventScroll: true });
      }
    });
    observer.observe(dialog, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [focus.ref]);

  return createPortal(<div className="yomi-dialog-backdrop yomi-book-dialog-backdrop" onClick={(event) => {
    if (event.target === event.currentTarget) dismiss();
  }}>
    <div {...focus} className="yomi-dialog yomi-book-dialog" data-variant={variant}
      role="dialog" aria-modal="true" aria-labelledby={id} aria-describedby={subtitle ? id + "-description" : undefined}>
      <header className="yomi-book-dialog-head">
        <div>
          <h2 id={id}>{title}</h2>
          {subtitle && <p id={id + "-description"}>{subtitle}</p>}
        </div>
        <div className="yomi-book-dialog-actions">
          <button ref={closeButton} type="button" className="yomi-icon-button" aria-label={t("close")} data-tooltip="" disabled={busy} onClick={dismiss}><X aria-hidden="true" /></button>
          {action}
        </div>
      </header>
      <div className="yomi-book-dialog-body">{children}</div>
    </div>
  </div>, document.querySelector(".yomi-privacy-content") ?? document.body);
}
