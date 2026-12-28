# Cuisine — a custom WordPress site and a React Native app

*Public showcase of private repositories. Updated December 28, 2026. Written with Grok Bot from measurements of the code: `theme_cuisine` at commit `af7c61f` (December 22, 2026) and `appli-cuisine` at commit `700053a` (December 15, 2026).*

*The source code of the WordPress theme and of the mobile app is kept in private repositories. This repository presents the project, its architecture, and a few standalone code excerpts.*

**In short:** a WordPress site built as a custom theme, with no plugins, and a React Native / Expo app. Both share one custom REST API. The product goes from recipes to meal planning, then to the shopping list and to local shops and producers. It also includes local orders, a professional area, and a back-office.


## Screenshots

Public pages of the WordPress site, and demo-mode screens of the mobile app. More detail is in [screenshots/README.md](screenshots/README.md).

| WordPress homepage | WordPress vendor space |
|---|---|
| ![WordPress homepage with the logo, banner, hero image and four entry cards](screenshots/web-home.png) | ![Professional vendor space: products, points of sale and the product sheet](screenshots/web-vendor.png) |

| Mobile search | Mobile filters | Mobile recipe | Mobile planning |
|---|---|---|---|
| ![Mobile search results](screenshots/mobile-search.png) | ![Mobile search filters](screenshots/mobile-filters.png) | ![Mobile recipe detail](screenshots/mobile-recipe.png) | ![Mobile meal planning calendar](screenshots/mobile-planning.png) |

## Progress since November 14, 2026

Work with Grok Bot started on GitHub on November 14, 2026.

- **3 private code repositories:** `theme_cuisine` (the WordPress site), `appli-cuisine` (the mobile app), and a second WordPress project.
- **1 public showcase repository:** this one.
- **164 commits on the Cuisine ecosystem alone:** 160 on `theme_cuisine` (67 on December 4, 2026) and 4 on `appli-cuisine`.

## WordPress theme (`theme_cuisine`)

### Stack and technical choices

- **WordPress + custom theme, zero plugins.** The back-office, payments, consent, statistics, notifications and bot protection live in the theme.
- **MySQL 8.** 87 project tables named in `CREATE TABLE` statements in the SQL documentation (recipes, planning, shopping lists, orders, pros and points of sale, ads, billing, subscriptions, statistics, consent, AI). The points-of-sale table uses a geographic `POINT` type with a spatial index.
- **Few third-party libraries, all served locally:** Stripe (PHP), Dompdf (PDF invoices), Leaflet (map), DOMPurify (browser-side XSS protection).

### Theme architecture

| Folder | Contents |
|---|---|
| `inc/` | 159 PHP files in 14 domains: `admin/` (50 files), `Helpers/` (29), `api/` (20), `ajax/` (13), `stats/`, `my-account/`, `social/`, `theme-setup/`, `consent/`, `cron/`, `diffus-pub/`, `ia/`, `geo/`… |
| Templates | 25 root templates + 40 `template-parts/` |
| `js/` | 47 front-end scripts, 23 admin scripts, 9 internal library files (including the 4 files of the custom autocomplete) |
| `sass/` | 67 SCSS files, plus `style.scss` at the theme root |

### Code volume (excluding third-party libraries and minified files)

| Language | Files | Lines |
|---|---:|---:|
| PHP | 224 | 84,442 |
| JavaScript | 79 | 40,437 |
| SCSS | 68 | 24,034 |
| SQL (`documentation/SQL/`) | 17 | 2,646 |
| **Total** | **388** | **151,559** |

CSS generated from SCSS is not counted. On December 4, 2026, the same measure was 335 files and 127,347 lines.

### Fewer dependencies: internal libraries

- **Custom autocomplete** (`js/lib/autocomplete/`, 4 files, 862 lines, no jQuery). It replaces jQuery UI on public pages and Chosen in the recipe editor. An excerpt is in [`examples/web/autocomplete/`](examples/web/autocomplete/).
- **Server-side geography.** Distance calculation (haversine formula) and sector lookup run on the server.

### Security (counted in the PHP code)

- **403** nonce calls (`wp_create_nonce`, `wp_verify_nonce`, `check_ajax_referer`).
- **609** prepared queries (`$wpdb->prepare`).
- **1,513** output escapes (`esc_html`, `esc_attr`, `esc_url`, `wp_kses`) and **808** input sanitizations (`sanitize_*`, `absint`, `intval`).
- **122** capability checks (`current_user_can`). Professional accounts are validated by the administrator.
- **Turnstile** bot protection.
- **HTTP headers:** HSTS, CSP, X-Frame-Options, COOP, Referrer-Policy, nosniff.
- **Stripe keys** are read from the environment or settings, not written in the code.

### REST API and recent work

- The REST API is mostly under the `cuisine/v1` namespace, with one older public search route under `custom/v1`.
- On December 4, 2026, the API had 16 `register_rest_route` calls, 18 routes and 21 endpoints. The source now contains 42 textual `register_rest_route` occurrences, and many routes are registered through a shared helper. Counting those registrations, the API exposes about **153 routes**.
- The site has **229** distinct AJAX actions (262 `wp_ajax_*` hooks in PHP, 30 of them also registered for logged-out visitors). Where an action and a REST route cover the same operation, both call the same shared function. See [`examples/web/logique-commune.php`](examples/web/logique-commune.php).
- Recent milestones include local orders, the cart, pickup by QR code, and the vendor workflow with Stripe.

## Mobile app (`appli-cuisine`)

The native app is built. It is no longer only planned.

- **Stack:** React Native 0.88, Expo SDK 58, React 19.3, TypeScript 6 in strict mode. Targets: iOS, Android, and Web (`react-native-web`).
- **Size:** 82 TypeScript files (`.ts` and `.tsx`), 12,548 lines.
- **Screens:** 12 screens (home, search, recipe, new recipe, ingredient, planning and shopping, account, sign-in, contact, legal notice, vendor area, professional ads), plus side panels (calendar, group chat, timer and conversions). 18 component files.
- **Languages:** French and English, in 9 i18n files.
- **API client:** a hardened REST client, with tokens kept by `expo-secure-store` on iOS and Android. 12 endpoint modules.
- **Connected to the real API:** authentication, catalog, search and recipe pages, referentials, planning, reviews, contact, profile and preferences.
- **Demo mode:** isolated, and off unless explicitly enabled for local visual checks with fictional data.


## Code excerpts

Standalone excerpts from the private repositories. See also [examples/README.md](examples/README.md).

- Custom vanilla JavaScript autocomplete, no jQuery:
  - [`examples/web/autocomplete/core.js`](examples/web/autocomplete/core.js)
  - [`examples/web/autocomplete/ajax.js`](examples/web/autocomplete/ajax.js)
  - [`examples/web/autocomplete/select.js`](examples/web/autocomplete/select.js)
  - [`examples/web/autocomplete/address.js`](examples/web/autocomplete/address.js)
- [`examples/web/logique-commune.php`](examples/web/logique-commune.php) — shared PHP helper so one business function can answer both an AJAX action and a REST route.
- [`examples/mobile/tokenStorage.ts`](examples/mobile/tokenStorage.ts) — token storage with SecureStore on iOS and Android, and memory only on the web.
- [`examples/mobile/api.ts`](examples/mobile/api.ts) — hardened REST client: one shared renewal on 401, ETag cache, timeouts and response-size limit.

## Documentation in this repository

- [Architecture overview](architecture/overview.md)
- [Security approach](security.md)
- [How the project is built with Grok Bot](workflow.md)
- [Screenshots](screenshots/README.md)
- [Code excerpts](examples/README.md)


## Why Grok for Builders

With Grok for Builders (Ultra / early access), Christophe wants to finish wiring and polishing the React Native / Expo mobile app alongside the WordPress REST API (`cuisine/v1`), and complete security hardening (CSP cleanup and full test coverage) ahead of production launch. Beyond this project, he also wants to explore new programming languages and different kinds of development — including building a mobile game with Unity — and test new models and agent workflows on real codebases. Having built solo so far while limited to consumer/premium subscriptions, this access would let him reach his full potential.

## Background

This is Christophe's **first development project**. His only prior training is an **OpenClassrooms WordPress course, around 2024**. He has been the **sole developer** for about two years.

The project started about two years ago using **Grok chat and VS Code**. Working solo locally, Christophe had no need for GitHub at first, and built everything **self-funded, using only consumer and premium AI subscriptions (such as X / Grok)**, with no development team and no enterprise budget. Since **November 14, 2026**, the code has been on GitHub and he has been using **Grok Bot** in a more structured way, while remaining the person who validates changes, tests them, and decides what is released.

The source code, the database schema and the detailed API specification stay in the private repositories.
