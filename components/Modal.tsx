"use client";
import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { createPortal } from "react-dom";
export default function Modal({
    title,
    closeLabel,
    onClose,
    children,
    wide = false,
    backLabel,
    hasUnsavedChanges = false,
    discardText,
}: {
    title: string;
    closeLabel: string;
    onClose: () => void;
    children: React.ReactNode;
    wide?: boolean;
    backLabel?: string;
    hasUnsavedChanges?: boolean;
    discardText?: {
        title: string;
        note: string;
        keep: string;
        discard: string;
    };
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const requestClose = () => {
        if (confirmDiscard) setConfirmDiscard(false);
        else if (hasUnsavedChanges && discardText) setConfirmDiscard(true);
        else onClose();
    };
    const closeRef = useRef(onClose);
    closeRef.current = requestClose;
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        const original = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        ref.current?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") closeRef.current();
            if (event.key !== "Tab") return;
            const nodes = Array.from(
                ref.current?.querySelectorAll<HTMLElement>(
                    'button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]',
                ) || [],
            ).filter((el) => !el.closest("[inert]"));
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
        const app =
            document.querySelector<HTMLElement>(".app") ||
            document.querySelector<HTMLElement>(".admin-shell");
        const previousInert = app?.inert;
        if (app) app.inert = true;
        document.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = original;
            document.removeEventListener("keydown", onKey);
            if (app) app.inert = previousInert || false;
            if (previous?.isConnected) previous.focus();
        };
    }, []);
    useEffect(() => {
        if (confirmDiscard)
            ref.current
                ?.querySelector<HTMLElement>(".discard-panel button")
                ?.focus();
    }, [confirmDiscard]);
    if (typeof document === "undefined") return null;
    return createPortal(
        <div
            className="modal-overlay"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) requestClose();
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
                    {backLabel ? (
                        <button className="modal-back" onClick={requestClose}>
                            <Icon
                                name="arrow"
                                size={18}
                                style={{ transform: "rotate(180deg)" }}
                            />
                            {backLabel}
                        </button>
                    ) : (
                        <span className="modal-eyebrow">BLIZKO</span>
                    )}
                    <button
                        className="icon-button"
                        onClick={requestClose}
                        aria-label={closeLabel}
                    >
                        <Icon name="close" />
                    </button>
                </div>
                {confirmDiscard && discardText && (
                    <div className="discard-panel" role="alert">
                        <h3>{discardText.title}</h3>
                        <p>{discardText.note}</p>
                        <button
                            className="primary-button"
                            onClick={() => setConfirmDiscard(false)}
                        >
                            {discardText.keep}
                        </button>
                        <button
                            className="outline-button danger"
                            onClick={onClose}
                        >
                            {discardText.discard}
                        </button>
                    </div>
                )}
                <div inert={confirmDiscard}>{children}</div>
            </div>
        </div>,
        document.body,
    );
}
