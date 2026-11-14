import type { Profile } from "../server/contracts";
import { uxWords } from "./ux-text.ts";
import { dictionaries, type Lang } from "./i18n.ts";
// Re-project on every render, including the render immediately after logout.
export function visibleProfile(
    profile: Profile,
    signedIn: boolean,
    lang: Lang,
): Profile {
    if (signedIn && !profile.anonymous) return profile;
    const number =
        (parseInt(profile.id.replace(/[^a-f0-9]/gi, "").slice(-4) || "0", 16) %
            900) +
        100;
    return {
        ...profile,
        anonymous: true,
        userId: "",
        name: `${uxWords[lang].anonymous} ${number}`,
        bio: "",
        avatarUrl: null,
        area: uxWords[lang].guestArea,
    };
}
