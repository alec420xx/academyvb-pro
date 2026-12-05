# AcademyVB Pro

Volleyball lineup and rotation planner for WVBA coaches: drag players around the court for serve receive, offense and defense, plan per rotation, print game plans, and scout opponents.

Live: https://academyvb-pro.vercel.app (Vercel deploys on push to `main`).

## Accounts and data
- Coaches sign in with Google (Firebase Auth). Each coach's teams, lineups and scouting live in their own Firestore doc, `users/{uid}`, and the Firestore rules keep it private to that coach.
- Every team has its own roster and lineups. Every lineup keeps its own rotations, phases, drawings and notes.
- Edits save automatically (debounced) and sync live to the same coach's other devices and tabs.

## Run locally
1. `npm install`
2. Create `.env.local` with the `VITE_FIREBASE_*` values from the Firebase console (Project settings → Your apps). They're the same public web-config values that ship in the production bundle.
3. `npm run dev` → http://localhost:3000

In dev, the sign-in screen also shows **Dev: Coach-A / Coach-B** buttons. They're fake local accounts stored in localStorage, for testing multiple users without Google. They're compiled out of production builds.

## Styling
Tailwind (built, not the CDN) with the Academy Pro Shop palette in `tailwind.config.js`: warm blacks, bone text, red `#ef2637`, Archivo and JetBrains Mono. Shared page chrome lives in `components/Shell.tsx`, global type rules in `index.css`.
