declare namespace Cloudflare {
    interface Env {
        RUNTIME_KIND?: string;
        ANALYTICS_ENABLED?:string; ANALYTICS_POLICY_VERSION?:string; ANALYTICS_RETENTION_DAYS?:string; ANALYTICS_RELEASE?:string;
        MOBILE_REDIRECT_URIS?: string;
        DATA_REGION?: string; LEGAL_READY?: string;
        LEGAL_OPERATOR_NAME?: string; LEGAL_OPERATOR_ADDRESS?: string; LEGAL_CONTACT_EMAIL?: string; LEGAL_OPERATOR_TAX_ID?: string; LEGAL_POLICY_VERSION?: string;
        EMAIL_SUBSCRIPTIONS_ENABLED?: string; EMAIL_OUTBOX_KEY?: string;
        SMTP_HOST?: string; SMTP_PORT?: string; SMTP_FROM?: string; SMTP_USER?: string; SMTP_PASSWORD?: string;

        GOOGLE_SITE_VERIFICATION?: string;
        YANDEX_SITE_VERIFICATION?: string;
        DB?: D1Database;
        BUCKET?: R2Bucket;
        APP_ORIGIN?: string;
        VAPID_PUBLIC_KEY?: string;
        VAPID_PRIVATE_KEY?: string;
        MAINTENANCE_TOKEN?: string;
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
