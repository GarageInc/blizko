"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    defaultRoute,
    parseRoute,
    routeUrl,
    type AppRoute,
} from "./navigation";
export function useAppRoute() {
    const [route, setRoute] = useState(defaultRoute);
    const ref = useRef(route);
    ref.current = route;
    useEffect(() => {
        const read = () => {
            const next = parseRoute(location.search);
            ref.current = next;
            setRoute(next);
        };
        read();
        window.addEventListener("popstate", read);
        return () => window.removeEventListener("popstate", read);
    }, []);
    const navigate = useCallback(
        (patch: Partial<AppRoute>, replace = false) => {
            const next = { ...ref.current, ...patch };
            const url = routeUrl(location.search, next);
            ref.current = next;
            setRoute(next);
            if (url !== location.pathname + location.search)
                history[replace ? "replaceState" : "pushState"](
                    {
                        blizko: true,
                        overlay: Boolean(next.dialog || next.task),
                    },
                    "",
                    url,
                );
        },
        [],
    );
    const dismiss = useCallback(() => {
        if (history.state?.blizko && history.state.overlay) history.back();
        else navigate({ dialog: null, pro: null, task: null }, true);
    }, [navigate]);
    return { route, navigate, dismiss };
}
