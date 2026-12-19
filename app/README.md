# Silverton Spares app

Phone site for finding and receiving spare parts. It is a Vite app deployed as a Cloudflare Worker with static assets. Staff open it in the phone browser or add it to the home screen.

The phone opens on Find. Scan or type a part, and on hand is shown for the matches. Receive is a separate screen. Android Chrome is the first phone to prove. Scan uses the rear camera for a QR code or a barcode. The same page is what an iPhone will open later. The camera does not work on a laptop-only address.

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

## Parts upload

`app/public/parts-upload-template.csv` is the file for Receive → Upload parts. Open it in Excel, replace the example row, and save as CSV. The manufacturer part number, name, category code, and color code are required. The assembly letter is the factory part letter. The picture column is a file name, not the image.

## Cloudflare Workers

The dashboard build form has no output-directory field. `wrangler.jsonc` points the deploy at `./dist`.

- Root directory: `app`
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Build environment variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`

Do not set `SUPABASE_SERVICE_ROLE_KEY` on this project.
