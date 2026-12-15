# Public site deployment (neluun.app)

Static pages only: index, privacy, terms, support, kids-privacy, site.css. Source: `site-public/`. No code, no database, no secrets.

## Worker

- Name: `neluun-site` (Workers Builds, Git repository `LIN-HUI-PI/LIN.N-V7`)
- Production branch: `neluun-v9-5-safety` (the build refuses any other branch when `WORKERS_CI` is set)
- Build command: `node scripts/prepare_v95_worker.mjs site`
- Deploy command: `npx wrangler deploy -c wrangler.v95.site.generated.jsonc`
- Root directory: `/`
- Build variables: none
- API token: reuse the existing build token

## Custom domain

Workers & Pages -> `neluun-site` -> Settings -> Domains & Routes -> Add -> Custom domain -> `neluun.app`.
Do not touch the MX records (Email Routing for `support@neluun.app`).

## Retry behaviour

"Retry build" repeats the old commit and branch. After changing the production branch, a new commit on that branch is required to trigger a build.

## Verification

- `https://neluun.app/` , `/privacy.html`, `/terms.html`, `/support.html`, `/kids-privacy.html` return 200.
- `support.html` contains `support@neluun.app` and the lost-authenticator section.
- `app.neluun.app` and `kids.neluun.app` are unchanged.
