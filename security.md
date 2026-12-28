# Security approach

Security is part of the design of both the WordPress site and the mobile app. This page describes practices that are in place. It does not list internal review notes.

## WordPress site

- **Nonces** protect form and AJAX requests (403 calls counted in the PHP code).
- **Prepared queries** (`$wpdb->prepare`, 609 calls) are used for database access.
- **Output escaping** (`esc_html`, `esc_attr`, `esc_url`, `wp_kses`, 1,513 calls) and **input sanitization** (`sanitize_*`, `absint`, `intval`, 808 calls).
- **Capability checks** (`current_user_can`, 122 calls) separate visitors, members, professional accounts and administrators. Professional accounts are validated by the administrator.
- **Turnstile** is used for bot protection.
- **HTTP headers** include HSTS, CSP, X-Frame-Options, COOP, Referrer-Policy and `nosniff`.
- **Stripe keys** are read from the environment or from settings. They are not written in the source code.
- Public routes, signed-in member routes, and professional or administration areas are separated.

## Mobile app

- **Token storage:** on iOS and Android, tokens are stored with `expo-secure-store` (Keychain / Keystore), available only while the device is unlocked, and not backed up to another device.
- **Web target:** tokens stay in memory only. They are not written to `localStorage`, `sessionStorage` or readable cookies, and they are cleared on sign-out.
- **Transport:** HTTPS is required outside local development. HTTP is accepted only for local development hosts.
- **Request checks:** allowed HTTP methods are listed explicitly, route paths are checked, automatic redirects are refused, and requests have a timeout and a response-size limit.
- **Session renewal:** a 401 triggers a single shared token renewal. A definitive failure clears the tokens and the cache.
- **Android permissions:** the app does not request sensitive permissions. Unused permissions, including camera, microphone, contacts, storage, precise location, SMS, phone and Bluetooth, are blocked in the Expo configuration.
- **No secrets in the repository:** the API base URL comes from an environment variable, and no production credential is committed.

## Scope

This showcase does not publish credentials, database dumps, or internal documentation.
