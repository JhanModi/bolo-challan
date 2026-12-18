// Release settings. Bump APP_VERSION for every build you send to the shop;
// `npm run build` copies it into the service worker so phones pick up the update.
export const APP_VERSION = '0.2.0';

// Remind him to send a backup when the last one is older than this.
export const BACKUP_REMIND_DAYS = 3;

// Demo challans live in their own number range so they never touch real numbering.
export const DEMO_NO_BASE = 900000;

// A bill left open longer than this isn't counted in "time per bill".
export const MAX_BILL_MS = 10 * 60 * 1000;
