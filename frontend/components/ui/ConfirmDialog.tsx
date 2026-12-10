"use client";

import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: "danger" | "default";
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (accepted: boolean) => void;
  pathname: string;
}

const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(null);
ConfirmContext.displayName = "ConfirmDialogContext";

export function useConfirmDialog() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirmDialog requires ConfirmDialogProvider");
  return confirm;
}

export function ConfirmDialogProvider({ children }: { children: React.ReactNode }) {
  const [requests, setRequests] = useState<ConfirmRequest[]>([]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const pending = useRef(new Set<ConfirmRequest["resolve"]>());
  const titleId = useId();
  const descriptionId = useId();
  const request = requests[0];

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    pending.current.add(resolve);
    setRequests((current) => [...current, { ...options, resolve, pathname: window.location.pathname }]);
  }), []);

  const finish = useCallback((accepted: boolean) => {
    if (!request || !pending.current.delete(request.resolve)) return;
    dialogRef.current?.close();
    request.resolve(accepted && request.pathname === window.location.pathname);
    setRequests((current) => current.slice(1));
  }, [request]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!request || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!dialog.open) {
      dialog.showModal();
      cancelRef.current?.focus();
    }
    return () => { document.body.style.overflow = previousOverflow; };
  }, [request]);

  useEffect(() => {
    const waiting = pending.current;
    const cancelAll = () => {
      waiting.forEach((resolve) => resolve(false));
      waiting.clear();
      dialogRef.current?.close();
      setRequests([]);
    };
    window.addEventListener("popstate", cancelAll);
    window.addEventListener("auth:logout", cancelAll);
    return () => {
      window.removeEventListener("popstate", cancelAll);
      window.removeEventListener("auth:logout", cancelAll);
      waiting.forEach((resolve) => resolve(false));
      waiting.clear();
    };
  }, []);

  const danger = request?.variant !== "default";

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
          const target = event.shiftKey && document.activeElement === buttons[0]
            ? buttons[buttons.length - 1]
            : !event.shiftKey && document.activeElement === buttons[buttons.length - 1]
              ? buttons[0]
              : null;
          if (target) { event.preventDefault(); target.focus(); }
        }}
        onCancel={(event) => { event.preventDefault(); finish(false); }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) finish(false);
        }}
        className="m-auto w-[calc(100%_-_2rem)] max-w-md max-h-[calc(100dvh_-_2rem)] overflow-y-auto rounded-2xl border border-[#e8dccb] bg-[#fffcf7] p-0 text-[#493126] shadow-[0_24px_80px_-16px_rgba(49,35,23,0.4)] backdrop:bg-[#30251c]/45 backdrop:backdrop-blur-[2px]"
      >
        {request && (
          <form onSubmit={(event) => { event.preventDefault(); finish(true); }}>
            <div className="p-6 sm:p-7">
              <div aria-hidden="true" className={`mb-5 flex h-11 w-11 items-center justify-center rounded-xl border ${danger ? "border-red-200 bg-red-50 text-[#a33329]" : "border-emerald-200 bg-emerald-50 text-[#52775b]"}`}>
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                  {danger
                    ? <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                    : <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />}
                </svg>
              </div>
              <h2 id={titleId} className="text-xl font-semibold tracking-tight leading-snug">{request.title}</h2>
              <p id={descriptionId} className="mt-3 text-sm leading-relaxed text-[#786352]">{request.description}</p>
            </div>
            <div className="flex flex-col-reverse gap-2.5 border-t border-[#eee5d9] bg-[#f8f4ec] px-6 py-4 sm:flex-row sm:justify-end sm:px-7">
              <button ref={cancelRef} type="button" onClick={() => finish(false)} className="min-h-11 rounded-xl border border-[#dfd2c1] bg-[#fffcf7] px-5 text-sm font-semibold text-[#665547] transition-colors hover:bg-[#eee5d9] cursor-pointer">
                Hủy
              </button>
              <button type="submit" className={`min-h-11 rounded-xl px-5 text-sm font-semibold text-white transition-colors cursor-pointer ${danger ? "bg-[#a33329] hover:bg-[#85281f]" : "bg-[#52775b] hover:bg-[#42634a]"}`}>
                {request.confirmLabel}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </ConfirmContext.Provider>
  );
}
