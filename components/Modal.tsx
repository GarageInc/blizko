"use client";
import { useEffect, useRef } from "react";
import Icon from "./Icon";
export default function Modal({
    title,
    closeLabel,
    onClose,
    children,
    wide = false,
}: {
    title: string;
    closeLabel: string;
    onClose: () => void;
    children: React.ReactNode;
    wide?: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        const original = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        ref.current?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") closeRef.current();
            if (event.key !== "Tab") return;
            const nodes = ref.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]',
            );
            if (!nodes?.length) return;
            const first = nodes[0],
                last = nodes[nodes.length - 1];
            if (
                event.shiftKey &&
                (document.activeElement === first ||
                    document.activeElement === ref.current)
            ) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = original;
            document.removeEventListener("keydown", onKey);
            previous?.focus();
        };
    }, []);
    return (
        <div
            className="modal-overlay"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div
                className={`modal ${wide ? "wide" : ""}`}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                tabIndex={-1}
                ref={ref}
            >
                <div className="modal-top">
                    <span className="modal-eyebrow">BLIZKO</span>
                    <button
                        className="icon-button"
                        onClick={onClose}
                        aria-label={closeLabel}
                    >
                        <Icon name="close" />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}
