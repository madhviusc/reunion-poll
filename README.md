# Reunion poll

A one-page poll for our childhood friends' reunion: year, months, where to meet,
just us or with families, and who can help organize. Anyone with the link can vote,
no sign-up. Each person is identified by their email or phone number, so answering
again with the same one updates their answer instead of adding a second entry.

## Deploy on Railway
1. Railway → New Project → Deploy from GitHub repo → pick this repo.
2. Service → Settings → Networking → **Generate Domain**. That URL is the link for WhatsApp.
3. Service → right-click → **Attach Volume**, mount path `/data`.
4. Service → Variables:
   - `DATA_DIR=/data`  (keeps answers safe across redeploys)
   - `ADMIN_KEY=<any secret word>`  (for the organizer tools below)

## Organizer tools
- Download all answers: `https://<your-domain>/export.csv?key=<ADMIN_KEY>`
- Remove an entry: `DELETE https://<your-domain>/api/votes/<id>?key=<ADMIN_KEY>`
