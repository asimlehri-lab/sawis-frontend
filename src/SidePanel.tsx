import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  // Keep the content mounted while closed (the Square account keeps its own state and fetches).
  keepMounted?: boolean;
  children: ReactNode;
}

// A panel that slides in from the right (a sheet from the bottom on a phone). It holds the details of one thing so the
// page behind it does not grow: managing a sales source, or the Square account. Escape or a tap outside closes it.
export default function SidePanel({ open, title, subtitle, onClose, keepMounted = false, children }: Props) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open && !keepMounted) return null;
  return (
    <div className="sp-root" hidden={!open}>
      <div className="sp-scrim" onClick={onClose} />
      <aside className="sp" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="sp-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="sp-x" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="sp-body">{children}</div>
      </aside>
    </div>
  );
}
