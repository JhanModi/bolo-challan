// Release settings. Bump APP_VERSION for every build you send to the shop;
// `npm run build` copies it into the service worker so phones pick up the update.
export const APP_VERSION = '0.5.1';

// Which exact build is running: `npm run build` stamps the content hash here (the
// same one as in the service worker). Shown at the bottom of Settings, so two
// builds with the same APP_VERSION can still be told apart.
export const BUILD = 'dev';

// Remind him to send a backup when the last one is older than this.
export const BACKUP_REMIND_DAYS = 3;

// Demo challans live in their own number range so they never touch real numbering.
export const DEMO_NO_BASE = 900000;

// A bill left open longer than this isn't counted in "time per bill".
export const MAX_BILL_MS = 10 * 60 * 1000;

// PIN lock: lock the app after this long without use (and on every start).
export const LOCK_AFTER_MS = 5 * 60 * 1000;

// Google Drive backup. Paste the OAuth "Web application" client ID from Google
// Cloud here (see PILOT.md, "Google Drive backup setup"). Empty = feature hidden.
// A client ID is not a secret: it is safe to commit.
export const GOOGLE_CLIENT_ID = '121061236630-iqr8ri5pmcj54hpi20hti4uv12n0p0b1.apps.googleusercontent.com';
// Daily backup files kept in his Drive.
export const DRIVE_KEEP = 30;
// With Drive connected, remind him to back up after this many hours.
export const DRIVE_REMIND_HOURS = 20;
