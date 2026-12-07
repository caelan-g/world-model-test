# World Model POC

Next.js 16 (App Router, TypeScript, Tailwind) + Supabase auth + TensorFlow.js.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and anon key
   (Supabase dashboard → Project Settings → API).
3. In Supabase → Authentication → Providers, make sure **Email** is enabled.
   For local dev you can turn off "Confirm email" so sign-up logs you in immediately.
4. `npm run dev` → http://localhost:3000

## Layout

```
src/
  app/
    login/            email + password login/sign-up (server actions)
    account/          example protected page
    auth/signout/     POST sign-out route
  lib/supabase/       browser, server, and proxy Supabase clients
  proxy.ts            Next 16 "proxy" (formerly middleware): refreshes auth session
  components/         (empty) UI components
scripts/              (empty) offline Node scripts, e.g. world-model training — run with `npx tsx scripts/<file>.ts`
public/models/        (empty) trained TF.js model files (model.json + weights .bin), loaded via tf.loadLayersModel("/models/...")
```

## Notes

- `@tensorflow/tfjs` is for the browser. Any component using it must be client-only (`"use client"`, or `next/dynamic` with `ssr: false`).
- `@tensorflow/tfjs-node` is a **devDependency** for offline training only. Never import it from `src/`.
- tfjs-node 4.22 uses `util` functions removed in Node 23+. Any script importing it must first `import "./shim-node-util";` (see `scripts/shim-node-util.ts`).
