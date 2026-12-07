# RESET Fleet Sales Desk

Client-only freight sales desk for RESET Fleet. It runs in the browser (Vite + TypeScript): shippers, pipeline, batches, contracts, analytics, and the Loads after-sale tab (status stepper, check calls, documents, needs-attention, copy-only email templates). Data stays in localStorage on the device. A passcode is a screen lock (salted PBKDF2 hash), not a server login. The desk never sends email, texts, or calls, and it does not call paid APIs.

Live site: https://joshuachaconfirstmillion.github.io/RESET--desk/

On first open, choose a passcode (6+ characters). Seed shippers and contracts load once. Use Backup → Export backup to move data to another device. The site is marked noindex.

## Develop

```
npm install
npm test
npm run build
```

The production build writes `site/` with Vite `base` set to `/RESET--desk/` so scripts, styles, the manifest, and icons resolve on GitHub Pages.

## Deploy

Pushes to `main` run tests, build, and deploy with GitHub Actions (`configure-pages`, `upload-pages-artifact`, `deploy-pages`). In the repo, set Settings → Pages → Build and deployment → Source to **GitHub Actions** once. The workflow's `enablement` flag cannot turn Pages on by itself: `GITHUB_TOKEN` is not allowed to create the Pages site.
