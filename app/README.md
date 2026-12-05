# Silverton Spares app

Phone site for receiving and viewing spare-parts stock. It is a Vite app deployed as a Cloudflare Worker with static assets. Staff open it in the phone browser or add it to the home screen.

## Local

```bash
cd app
cp env.example .env.local
```

Put the anon key in `.env.local` as `SUPABASE_ANON_KEY`. Then:

```bash
npm install
npm run dev
```

## Cloudflare Workers

The dashboard build form has no output-directory field. `wrangler.jsonc` points the deploy at `./dist`.

- Root directory: `app`
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Build environment variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`

Do not set `SUPABASE_SERVICE_ROLE_KEY` on this project.
