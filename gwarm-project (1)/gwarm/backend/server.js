// G-WARM server: serves the app and handles M-Pesa for till 7137690
const express = require('express');
const fs = require('fs');
const path = require('path');
const E = process.env;
const LIVE = E.MPESA_ENV === 'production';
const BASE = LIVE ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
if (!E.CALLBACK_TOKEN || !E.STAFF_KEY) throw new Error('Set CALLBACK_TOKEN and STAFF_KEY in .env');

const FILE = path.join(__dirname, 'payments.json'); // move to a database before heavy use
const db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : { prompts: {}, payments: {} };
const save = () => fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
const addPayment = (code, data) => {
  const old = db.payments[code] || {};
  db.payments[code] = { ...old, ...data, code, name: data.name || old.name || '' };
  save();
};

async function daraja(url, body) {
  const basic = Buffer.from(`${E.MPESA_KEY}:${E.MPESA_SECRET}`).toString('base64');
  const auth = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` },
  });
  if (!auth.ok) throw new Error('Safaricom rejected the consumer key or secret');
  const { access_token } = await auth.json();
  const res = await fetch(BASE + url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

const staff = (req, res, next) =>
  req.get('x-staff-key') === E.STAFF_KEY ? next() : res.status(401).json({ error: 'Wrong staff key' });
const hook = `/api/payments/${E.CALLBACK_TOKEN}`; // must not contain "mpesa"

// Send the payment prompt to the customer's phone
app.post('/api/prompt', staff, async (req, res) => {
  const phone = String(req.body.phone || '').replace(/\D/g, '').replace(/^0/, '254');
  const amount = Math.ceil(Number(req.body.amount));
  if (!/^254[17]\d{8}$/.test(phone) || !(amount > 0))
    return res.status(400).json({ error: 'Enter a valid phone number and add items' });
  const time = new Date(Date.now() + 3 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 14);
  try {
    const out = await daraja('/mpesa/stkpush/v1/processrequest', {
      BusinessShortCode: E.SHORTCODE,
      Password: Buffer.from(E.SHORTCODE + E.PASSKEY + time).toString('base64'),
      Timestamp: time,
      TransactionType: LIVE ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline',
      Amount: amount,
      PartyA: phone,
      PartyB: LIVE ? E.TILL_NUMBER : E.SHORTCODE,
      PhoneNumber: phone,
      CallBackURL: `${E.PUBLIC_URL}${hook}/prompt`,
      AccountReference: 'GWARM',
      TransactionDesc: 'Farm sale',
    });
    if (out.ResponseCode !== '0') return res.status(502).json({ error: out.errorMessage || 'Prompt not sent' });
    db.prompts[out.CheckoutRequestID] = { status: 'waiting' };
    save();
    res.json({ id: out.CheckoutRequestID });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get('/api/prompt/:id', staff, (req, res) => res.json(db.prompts[req.params.id] || { status: 'unknown' }));
app.get('/api/payments', staff, (req, res) => res.json(Object.values(db.payments).slice(-20).reverse()));

// Result of a prompt
app.post(`${hook}/prompt`, (req, res) => {
  const r = req.body?.Body?.stkCallback;
  if (r && db.prompts[r.CheckoutRequestID]) {
    if (r.ResultCode === 0) {
      const m = Object.fromEntries(r.CallbackMetadata.Item.map((i) => [i.Name, i.Value]));
      db.prompts[r.CheckoutRequestID] = { status: 'paid', code: m.MpesaReceiptNumber, amount: m.Amount };
      addPayment(m.MpesaReceiptNumber, { amount: m.Amount });
    } else db.prompts[r.CheckoutRequestID] = { status: 'failed', reason: r.ResultDesc };
    save();
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

// Customers who pay the till directly
app.post(`${hook}/confirmation`, (req, res) => {
  const p = req.body || {};
  if (p.TransID)
    addPayment(p.TransID, {
      amount: Number(p.TransAmount),
      name: [p.FirstName, p.MiddleName, p.LastName].filter(Boolean).join(' '),
    });
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});
app.post(`${hook}/validation`, (req, res) => res.json({ ResultCode: 0, ResultDesc: 'Accepted' }));

if (process.argv[2] === 'register') {
  daraja('/mpesa/c2b/v2/registerurl', {
    ShortCode: E.SHORTCODE,
    ResponseType: 'Completed',
    ConfirmationURL: `${E.PUBLIC_URL}${hook}/confirmation`,
    ValidationURL: `${E.PUBLIC_URL}${hook}/validation`,
  }).then(console.log);
} else app.listen(E.PORT || 3000, () => console.log(`Open http://localhost:${E.PORT || 3000}`));
