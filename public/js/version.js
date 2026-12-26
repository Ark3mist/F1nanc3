// Written by `npm run release`. Newest first.
export const RELEASES = [
  { version: "26.12.26-v2", build: "f7862a9c56d1", notes: ["Combine a backup with this device instead of replacing it","Preview before combining, and undo after"] },
  { version: "26.12.26-v1", build: "64287bfb25f1", notes: ["Opens without a passphrase. You can add one in Vault & Rules","Cash button to record cash payments in one step","Ledger descriptions use the dashboard colours","Dots mark recurring payments"] },
  { version: "26.12.25-v12", build: "cfb84f76c1be", notes: ["Update centre with version numbers and notes","Day and night mode"] },
  { version: "26.12.25-v11", build: "", notes: ["Change many categories at once, with undo"] },
  { version: "26.12.25-v10", build: "", notes: ["Plan tab with commitments and savings","Sort the ledger by cost","Your own categories"] },
];
export const VERSION = RELEASES[0].version;
