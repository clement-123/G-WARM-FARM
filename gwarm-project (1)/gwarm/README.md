# G-WARM Farm Management System (till 7137690)

1. `cd backend`, then `npm install`.
2. Copy `.env.example` to `.env` and fill it in from the Daraja portal.
3. `npm start`, then open http://localhost:3000 (not Live Server).
4. Safaricom must reach `PUBLIC_URL`, so use a hosted server or an HTTPS tunnel.

Sandbox: keep MPESA_ENV=sandbox and SHORTCODE=174379.
Live: MPESA_ENV=production, SHORTCODE=your store number, PASSKEY=your live passkey,
then run `npm run register` once so direct till payments reach the server.

A payment prompt returns no payer name, so type it in if it is blank.
Never commit `.env` or `payments.json`. GitHub Pages cannot send prompts.
