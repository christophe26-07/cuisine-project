# Architecture overview

The Cuisine project has two clients and one server.

- The **WordPress site** is a custom theme. It renders the public pages and the back-office, and it holds the business rules.
- **MySQL 8** stores the project data: recipes, planning, shopping lists, orders, producers and points of sale, ads, billing and subscriptions.
- A **REST API** (`cuisine/v1`, plus one older public search route under `custom/v1`) returns JSON for the mobile app.
- The **mobile app** is written in React Native, Expo and TypeScript. It runs on iOS, Android and the web, and it calls the same API.

```mermaid
flowchart LR
  Web["WordPress site\ncustom theme"] --> Core["Business logic\nPHP + MySQL 8"]
  App["Mobile app\nReact Native / Expo / TypeScript"] -->|"HTTPS + Bearer token"| API["REST API\ncuisine/v1"]
  API --> Core
```

## WordPress site

The theme is written in PHP, JavaScript and SCSS. It does not depend on plugins for its own features. Shared PHP helpers let an AJAX action and a REST route call the same business function, so the website and the app follow the same rules.

A custom autocomplete library, written in plain JavaScript, is used on the public pages and in the recipe editor. Distance and sector lookup are done on the server.

## Mobile app

The app has 12 screens and several side panels. Navigation and state are handled with React contexts, without a third-party router or store library.

The REST client reads the API base URL from the environment variable `EXPO_PUBLIC_API_URL`. It sends a Bearer token, renews the session once when a request returns 401, and keeps a small in-memory ETag cache. A demo mode exists for local visual checks. It is off by default and uses fictional data.

## What this page does not include

The table definitions and the full list of API routes stay in the private repositories.
