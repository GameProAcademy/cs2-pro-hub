/**
 * Switch for the 30-day inactivity lifecycle (Missão 3 · F2): the day-23 warning e-mail and the
 * day-30 deactivation that leads to the /reactivate flow.
 *
 * OFF since 2026-12-10, decided by the owner: the /reactivate flow has not been validated
 * end to end, because no demo of a test account is available. While OFF, the hourly
 * `account-lifecycle` job neither warns nor deactivates anyone. It still runs the pending
 * permanent-deletion jobs requested in the admin area.
 *
 * To turn it back on, set this to `true` in a reviewed PR after validating /reactivate with
 * a real demo.
 */
export const INACTIVITY_LIFECYCLE_ENABLED = false;
