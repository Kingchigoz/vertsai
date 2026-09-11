# Vertsai

**Develop the trader behind the trade.**

Vertsai is a trader-development platform. Trading data is the evidence layer, not the
purpose — the product exists to help traders understand and improve how they behave
under uncertainty, pressure, waiting, risk, confidence, mistakes and changing
information.

## Stack

- Next.js 16 (App Router, Turbopack)
- TypeScript (strict)
- Tailwind CSS v4 (CSS-first config — there is no `tailwind.config.js`; tokens live in `app/globals.css`)
- lucide-react

Planned: Firebase (Firestore, Authentication, Storage). **Not installed yet.**

## Getting started

```bash
npm install
npm run dev     # http://localhost:3000
```

```bash
npm run lint
npm run build
npx tsc --noEmit
```

## Temporary dependency workaround

`package.json` pins `jose@4.15.9` only under `firebase-admin` → `jwks-rsa`.
This is a temporary workaround for the Firebase Admin / jwks-rsa `ERR_REQUIRE_ESM`
failure in Next.js/Vercel serverless runtime. Remove it once upstream publishes a
compatible release.

## Structure

The app has three separate zones.

```
app/
  (marketing)/     public site        →  /
  (auth)/          sign in / sign up  →  /login, /signup
  app/             the private product →  /app/*
components/
  brand/           the official Vertsai marks
  ui/              base components
  layout/          application shell
  auth/            auth forms
lib/
  navigation.ts    the eight product sections, single source of truth
  cn.ts
public/brand/      brand SVGs — used verbatim, never redrawn
```

## Design tokens

All colour, type and spacing tokens are defined once in `app/globals.css` under
Tailwind v4's `@theme`. The six brand values come from the Vertsai brand assets and are
binding. Do not introduce a colour outside that scale.

Emerald is a **brand accent**, rationed to roughly two or three uses per screen: the
mark, the active navigation item, and one primary action. It is not a profit colour.

## Status

Milestone 1 — foundation. Brand tokens, typography, application shell, navigation,
base UI, public homepage, inert auth forms, and an empty Home dashboard.

There is no backend. Nothing displays trading data, and no statistic anywhere in the
interface is invented.
