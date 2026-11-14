import type { Profile } from "../lib/server/contracts";
import type { ExampleEntry } from "../lib/client/example-catalog";
import type { Lang, Text } from "../lib/client/i18n";
import { exampleWords } from "../lib/client/example-text";
import Icon from "./Icon";

export default function ExampleProfileDetails({ entry, profile, lang, t, onCreate }: {
    entry: ExampleEntry;
    profile: Profile;
    lang: Lang;
    t: Text;
    onCreate: () => void;
}) {
    const e = exampleWords[lang];
    return (
        <div className="example-profile-detail">
            <span className="example-badge"><Icon name="spark" size={14} />{e.badge}</span>
            <h2>{profile.name}</h2>
            <p className="muted">{t[profile.category]} · {e.area}</p>
            <div className="example-explanation"><Icon name="info" size={20} /><p>{e.readOnly}</p></div>
            <div className="profile-stats">
                <div><strong>{new Intl.NumberFormat(lang, { minimumFractionDigits: 1 }).format(profile.rating)}</strong><span>{e.reviews}</span></div>
                <div><strong>{new Intl.NumberFormat(lang, { style: "currency", currency: "RUB", maximumFractionDigits: 0 }).format(profile.priceFrom)}</strong><span>{t.from} · {e.badge}</span></div>
                <div><strong>{entry.works.length}</strong><span>{e.works}</span></div>
            </div>
            <p className="field-help">{e.generated}</p>
            <h3>{e.works}</h3>
            <ul className="public-work-list">
                {entry.works.map((work) => <li key={work.id}><Icon name="pin" size={18} /><div><strong>{t[profile.category]}</strong><span>{e.badge} · {e.area}</span></div></li>)}
            </ul>
            <h3>{e.reviews}</h3>
            {entry.reviews.map((review) => (
                <article className="review-card" key={review.id}>
                    <div className="review-header"><strong>{review.authorName}</strong><span className="example-badge">{e.badge}</span></div>
                    <span className="stars" aria-label={`${t.ratingSort}: ${review.rating}`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</span>
                    <p>{review.comment}</p>
                </article>
            ))}
            <button className="primary-button full" onClick={onCreate}>{e.create}<Icon name="arrow" size={18} /></button>
        </div>
    );
}
