"use client";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { createPortal } from "react-dom";
import { visibleViewport } from "../lib/client/mobile-viewport";
import "./mobile-support.css";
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
    const overlayRef = useRef<HTMLDivElement>(null);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const editingFocus = useRef<HTMLElement | null>(null);
    const wasDiscarding = useRef(false);
    const requestClose = () => {
        if (confirmDiscard) setConfirmDiscard(false);
        else if (hasUnsavedChanges && discardText) {
            editingFocus.current = document.activeElement as HTMLElement | null;
            setConfirmDiscard(true);
        }
        else onClose();
    };
    const closeRef = useRef(onClose);
    useLayoutEffect(() => { closeRef.current = requestClose; });
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        const scroll = { left: window.scrollX, top: window.scrollY };
        const original = {
            overflow: document.body.style.overflow,
            position: document.body.style.position,
            top: document.body.style.top,
            left: document.body.style.left,
            width: document.body.style.width,
        };
        document.body.style.overflow = "hidden";
        document.body.style.position = "fixed";
        document.body.style.top = `${-scroll.top}px`;
        document.body.style.left = `${-scroll.left}px`;
        document.body.style.width = "100%";
        ref.current?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") closeRef.current();
            if (event.key !== "Tab") return;
            const nodes = Array.from(
                ref.current?.querySelectorAll<HTMLElement>(
                    'button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]',
                ) || [],
            ).filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert], [hidden], fieldset[disabled]") && el.getClientRects().length > 0);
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
            Object.assign(document.body.style, original);
            document.removeEventListener("keydown", onKey);
            if (app) app.inert = previousInert || false;
            if (previous?.isConnected) previous.focus({ preventScroll: true });
            window.scrollTo({ ...scroll, behavior: "instant" });
        };
    }, []);
    useEffect(() => {
        let frame = 0;
        const update = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const viewport = visibleViewport(window.visualViewport || undefined);
                const overlay = overlayRef.current;
                if (!overlay) return;
                if (viewport) {
                    overlay.style.setProperty("--modal-viewport-height", `${viewport.height}px`);
                    overlay.style.setProperty("--modal-viewport-top", `${viewport.top}px`);
                } else {
                    overlay.style.removeProperty("--modal-viewport-height");
                    overlay.style.removeProperty("--modal-viewport-top");
                }
            });
        };
        update();
        window.visualViewport?.addEventListener("resize", update);
        window.visualViewport?.addEventListener("scroll", update);
        window.addEventListener("resize", update);
        return () => {
            cancelAnimationFrame(frame);
            window.visualViewport?.removeEventListener("resize", update);
            window.visualViewport?.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, []);
    useEffect(() => {
        if (confirmDiscard)
            ref.current
                ?.querySelector<HTMLElement>(".discard-panel button")
                ?.focus();
        else if (wasDiscarding.current) {
            const target = editingFocus.current;
            if (target?.isConnected && ref.current?.contains(target)) target.focus({ preventScroll: true });
            else ref.current?.focus({ preventScroll: true });
        }
        wasDiscarding.current = confirmDiscard;
    }, [confirmDiscard]);
    if (typeof document === "undefined") return null;
    return createPortal(
        <div
            className="modal-overlay mobile-modal-viewport"
            ref={overlayRef}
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
