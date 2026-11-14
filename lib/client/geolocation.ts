import type { AppRoute } from "./navigation";

type LocationBrowser = Pick<Geolocation, "getCurrentPosition">;
type TabStorage = Pick<Storage, "getItem" | "setItem">;
const entryKey = "blizko:entry-location:v1";

export function canApplyEntryLocation(start: AppRoute, latest: AppRoute) {
    return (
        start.lat === null && start.lng === null && start.district === 0 &&
        latest.lat === start.lat && latest.lng === start.lng &&
        latest.district === start.district && latest.dialog === start.dialog &&
        latest.task === start.task
    );
}

// Remember attempts for this tab, never coordinates. Manual retries remain available.
export function createEntryLocator() {
    let attempted = false;
    return {
        request(storage: () => TabStorage | undefined, request: () => void) {
            if (attempted) return;
            attempted = true;
            try {
                const tab = storage();
                if (tab?.getItem(entryKey)) return;
                tab?.setItem(entryKey, "1");
            } catch {
                // Browsing still works with blocked session storage.
            }
            request();
        },
    };
}

export function requestApproximateLocation(
    geo: LocationBrowser | undefined,
    success: (point: [number, number]) => void,
    failure: () => void,
) {
    if (!geo) {
        failure();
        return;
    }
    try {
        geo.getCurrentPosition(
            ({ coords: { latitude, longitude } }) => {
                if (
                    !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
                    Math.abs(latitude) > 90 || Math.abs(longitude) > 180
                ) {
                    failure();
                    return;
                }
                // Raw GPS never enters route state, search requests or profile drafts.
                success([
                    Math.round(latitude * 100) / 100,
                    Math.round(longitude * 100) / 100,
                ]);
            },
            failure,
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
    } catch {
        failure();
    }
}
