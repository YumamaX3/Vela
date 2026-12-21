"use client";

import { useEffect, useId } from "react";
import { cn } from "@/shared/utils/cn";
import { useScrollLock } from "@/shared/hooks/useScrollLock";
import { useAmbientPause } from "@/shared/hooks/useAmbient";
import { useFocusTrap } from "@/shared/hooks/useFocusTrap";
import Button from "./Button";

export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  footer,
  size = "md",
  closeOnOverlay = true,
  showTrafficLights = true,
  className,
}) {
  const sizes = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    full: "max-w-4xl",
  };

  // Was an inline `document.body.style.overflow = "hidden" / ""` effect identical
  // to the one in Drawer.js. A blind unlock means the LAST layer to close released
  // the page even while another was still open — reachable because
  // NineRemotePromoModal is mounted from Sidebar.js:324 and so sits on every
  // dashboard page. Now ref-counted across all three overlays.
  useScrollLock(isOpen);

  // The motion budget's half of the same contract: the ambient loops behind this
  // dialog must not repaint for a screen nobody can see. Registered here rather
  // than in the shell so the count follows what is actually mounted, and it is a
  // counter for exactly the reason useScrollLock is one — a ConfirmModal opening
  // on top of this Modal must not restart the tide when the confirm closes.
  useAmbientPause(isOpen);

  // Modal had no focus handling at all, so a keyboard user could Tab out of an
  // open dialog into the page behind it and activate controls they could not see.
  // It also made the scroll-lock bug reachable: with no trap, tabbing to the
  // sidebar opened NineRemotePromoModal (mounted from Sidebar.js:324, present on
  // every dashboard page), and closing it unlocked the page behind this Modal.
  const { ref: panelRef } = useFocusTrap(isOpen);

  // useId, not a constant: ConfirmModal renders a Modal, and a page can render a
  // ConfirmModal beside a plain Modal, so a hardcoded aria-labelledby target
  // would point both dialogs at the same heading.
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (e) => {
      if (e.key === "Escape" && isOpen) onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      {/* Overlay — aria-hidden because the content div carries the dialog role */}
      <div
        className="absolute inset-0 bg-black/45 fade-in"
        onClick={closeOnOverlay ? onClose : undefined}
        aria-hidden="true"
      />

      {/* Modal content */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className={cn(
          "vela-dialog relative flex max-h-[92dvh] w-full max-w-full flex-col bg-surface",
          "border border-border-subtle",
          "rounded-t-3xl sm:rounded-3xl shadow-[var(--shadow-elev)]",
          sizes[size],
          className
        )}
      >
        {/* Header */}
        {(title || showTrafficLights) && (
          <div className="flex shrink-0 items-center justify-between gap-3 pt-4 px-5 sm:px-6">
            {title && <h2 id={titleId} className="text-xl font-semibold tracking-tight text-text-main">{title}</h2>}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="ml-auto grid size-11 shrink-0 place-items-center rounded-full text-text-muted hover:bg-surface-2 hover:text-text-main motion-control"
            >
              <span className="material-symbols-outlined text-xl" aria-hidden="true">close</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 px-5 py-5 sm:px-6 overflow-y-auto custom-scrollbar">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-5 pt-2 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title = "Confirm",
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "danger",
  loading = false,
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            {cancelText}
          </Button>
          <Button variant={variant} onClick={onConfirm} loading={loading}>
            {confirmText}
          </Button>
        </>
      }
    >
      <p className="text-text-muted">{message}</p>
    </Modal>
  );
}
