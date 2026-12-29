// G-WARM M-Pesa C2B server (Daraja sandbox). Run: npm i express && node gwarm-mpesa-server.js
// Needs Node 18+, a public HTTPS address, and these environment variables:
// MPESA_KEY, MPESA_SECRET, SHORTCODE, PUBLIC_URL, CALLBACK_TOKEN (a long random string)
const express = require('express');
const fs = require('fs');
const { MPESA_KEY, MPESA_SECRET, SHORTCODE, PUBLIC_URL, CALLBACK_TOKEN, PORT = 3000 } = process.env;
if (!CALLBACK_TOKEN) throw new Error('Set CALLBACK_TOKEN');
const BASE = 'https://sandbox.safaricom.co.ke'; // change for live
const FILE = 'payments.json'; // move to PostgreSQL later

const load = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : []);
const app = express();
app.use(express.json());

// The callback address deliberately avoids the word "mpesa"
const path = `/api/payments/${CALLBACK_TOKEN}`;

app.post(`${path}/confirmation`, (req, res) => {
  const p = req.body;
  const all = load();
  if (p.TransID && !all.some((x) => x.code === p.TransID)) {
    all.push({
      code: p.TransID,
      amount: Number(p.TransAmount),
      name: [p.FirstName, p.MiddleName, p.LastName].filter(Boolean).join(' '),
      phone: p.MSISDN, // masked by Safaricom
      reference: p.BillRefNumber,
      time: p.TransTime,
    });
    fs.writeFileSync(FILE, JSON.stringify(all, null, 2));
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

app.post(`${path}/validation`, (req, res) => res.json({ ResultCode: 0, ResultDesc: 'Accepted' }));

// Run once: node gwarm-mpesa-server.js register
async function register() {
  const auth = Buffer.from(`${MPESA_KEY}:${MPESA_SECRET}`).toString('base64');
  const t = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
  }).then((r) => r.json());
  const out = await fetch(`${BASE}/mpesa/c2b/v2/registerurl`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ShortCode: SHORTCODE,
      ResponseType: 'Completed',
      ConfirmationURL: `${PUBLIC_URL}${path}/confirmation`,
      ValidationURL: `${PUBLIC_URL}${path}/validation`,
    }),
  }).then((r) => r.json());
  console.log(out);
}

if (process.argv[2] === 'register') register();
else app.listen(PORT, () => console.log(`Listening on ${PORT}`));
