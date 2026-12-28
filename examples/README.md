# Code excerpts

These files are standalone, read-only excerpts copied from the private repositories. They are not a runnable project, and they are not the full source code.

## Web

- [`web/autocomplete/`](web/autocomplete/) — custom autocomplete library from the WordPress theme (`js/lib/autocomplete/`, 4 files, 862 lines). Plain JavaScript, no jQuery. It covers keyboard navigation, ARIA list behavior, remote suggestions, and address fields. The files receive the AJAX URL and nonce values from the page; they do not contain secrets.
- [`web/logique-commune.php`](web/logique-commune.php) — shared PHP helper from the theme (`inc/Helpers/logique-commune.php`). It lets one business function serve both an AJAX response and a REST response, without exposing table definitions, credentials, or the route list.


## Mobile

- [`mobile/tokenStorage.ts`](mobile/tokenStorage.ts) — token storage for the app. `expo-secure-store` on iOS and Android, memory only on the web, with writes serialized and a full clear on sign-out.
- [`mobile/api.ts`](mobile/api.ts) — hardened REST client: environment-based base URL, HTTPS outside local development, method and path checks, timeouts, response-size limit, one shared renewal on 401, and an in-memory ETag cache. It imports response types, and it does not contain the endpoint catalog.
