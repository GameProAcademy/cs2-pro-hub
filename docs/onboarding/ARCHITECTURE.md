# Onboarding 1.0 — architecture

```
browser                                   server (TanStack server fn, caller's session + RLS)
───────                                   ──────────────────────────────────────────────────
ActivationGate ── useQuery(ACTIVATION) ─▶ getActivationState
  pending  → InitialAppLoader               profiles.created_at        (player cannot change it:
  error    → ActivationError (retry/logout)                              trigger guard_profile_role)
  active   → <Outlet/> (+ AcademyProvider)  is_admin_master RPC
  pending account:                          loadPlayerOverview          (same matches as /matches)
    allowed path → <Outlet/> + SetupDock    loadCoachExternalAccounts   (Steam/FACEIT link state)
    other path   → <Navigate to=/setup>     → decideActivation(...)     (pure, unit-tested)
```

- **One source of truth.** Gate, `/setup`, the dock, AppShell (Coach FAB) and `/academy` all read
  the same React Query key `ACTIVATION_QUERY_KEY`. Nothing is persisted: the decision is
  recomputed on every call, so it cannot drift from the canonical data and cannot be forged by
  the client (there is no client write that changes it).
- **Product gate, not data authorization.** Data access stays enforced by RLS (own data only). A
  client that bypassed the redirect would still only see its own (empty) data. The gate never
  widens any permission.
- **Fail closed for new accounts, never lock existing ones.** A failed profile read → error state
  (retry, sign out). A failed overview read only errors when the account is not already
  activated by role or grandfathering.
- **No redirect loops.** `/setup` and the other setup pages are always allowed; `/setup` for an
  activated account shows the completed state. Login/logout/recovery live outside
  `_authenticated` and are untouched; logout is in the setup header, the dock error and the
  account menu.
- **Uploads.** `MultiDemoUploader` calls the official `submitDemo` (pre-check, SHA-256, server
  registration with dedup, TUS, enqueue) — no new endpoint, no new pipeline. Concurrency 2; the
  same file (name+size+mtime) is never queued twice from the screen; the server answers repeated
  demos (`duplicateStatus`). After each upload the jobs list and the activation state are
  invalidated; both poll while work is pending (jobs 4 s, activation 10–15 s).
- **Slots.** `buildSlots` (pure): counted matches first, then the newest open jobs mapped through
  the pipeline's own `classifyDemoJob` → `onboardingStateOf` (no second state machine);
  identity-pending jobs link to `/upload?identify=<job>`.
- **Local data is UX only.** localStorage keeps "started" and skipped optional steps (per user id)
  and tutorial progress. None of it unlocks anything.
- **Cross-device / PWA.** Activation is server-derived, so it applies on every device and the
  installed PWA at the next query.
