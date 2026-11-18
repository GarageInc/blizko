"use client";
import {webAnalytics} from './analytics';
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
    const depth=useRef(0);
    useEffect(() => {
        depth.current=Number(history.state?.blizkoDepth)||0;
        const read = () => {
            const nextDepth=Number(history.state?.blizkoDepth)||0;
            if(nextDepth<depth.current)webAnalytics.emit('navigation_back','succeeded',{reason:'back'});
            depth.current=nextDepth;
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
                        blizkoDepth: replace?depth.current:++depth.current,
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
