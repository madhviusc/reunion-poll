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
Open `https://<your-domain>/admin` and enter your `ADMIN_KEY`. From there you can:
- see everyone's answers with their email or phone number,
- delete one answer, or delete all answers,
- download everything as a spreadsheet.

Visitors only see names and answers on the poll page; they can't see contacts or delete anything.
