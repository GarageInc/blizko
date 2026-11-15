declare namespace Cloudflare {
    interface Env {
        DB?: D1Database;
        BUCKET?: R2Bucket;
        APP_ORIGIN?: string;
        SITES_AUTH_ENABLED?: string;
        /** Legacy setting is ignored; retained for regression checks only. */
        ADMIN_USER_IDS?: string;
        ADMIN_GOOGLE_EMAIL?: string;
        GOOGLE_CLIENT_ID?: string;
        GOOGLE_CLIENT_SECRET?: string;
        YANDEX_CLIENT_ID?: string;
        YANDEX_CLIENT_SECRET?: string;
        VK_CLIENT_ID?: string;
        X_CLIENT_ID?: string;
        X_CLIENT_SECRET?: string;
    }
}
