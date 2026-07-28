import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);

const TO_EMAIL = process.env.TO_EMAIL || 'LittlesLNC@gulfcoastclinicalconsulting.com';
const FROM_EMAIL = process.env.FROM_EMAIL || 'LittlesLNC@gulfcoastclinicalconsulting.com';
const FROM_NAME = process.env.FROM_NAME || 'Gulf Coast Clinical Consulting';

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return await new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST');
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY not set');
    return res.status(500).json({ error: 'Email service not configured' });
  }

  const body = await readJson(req);
  const {
    name = '',
    firm = '',
    email = '',
    phone = '',
    case_type = '',
    summary = '',
    website = '',
  } = body;

  if (website) {
    return res.status(200).json({ ok: true });
  }

  const missing = [];
  if (!name.trim()) missing.push('name');
  if (!firm.trim()) missing.push('firm');
  if (!email.trim()) missing.push('email');
  if (!phone.trim()) missing.push('phone');
  if (!case_type.trim()) missing.push('case_type');
  if (!summary.trim()) missing.push('summary');
  if (missing.length) {
    return res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email address' });
  }

  if (summary.length > 5000 || name.length > 200 || firm.length > 200) {
    return res.status(400).json({ error: 'Field too long' });
  }

  const subject = `New case review request — ${name} (${firm})`;

  const adminHtml = `
    <div style="font-family:Georgia,serif;color:#111;line-height:1.5;max-width:640px">
      <h2 style="margin:0 0 12px">New Case Review Request</h2>
      <table style="border-collapse:collapse;width:100%;font-size:14px">
        <tr><td style="padding:6px 0;width:120px;color:#666">Name</td><td style="padding:6px 0"><strong>${esc(name)}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#666">Firm</td><td style="padding:6px 0">${esc(firm)}</td></tr>
        <tr><td style="padding:6px 0;color:#666">Email</td><td style="padding:6px 0"><a href="mailto:${esc(email)}">${esc(email)}</a></td></tr>
        <tr><td style="padding:6px 0;color:#666">Phone</td><td style="padding:6px 0"><a href="tel:${esc(phone)}">${esc(phone)}</a></td></tr>
        <tr><td style="padding:6px 0;color:#666">Case type</td><td style="padding:6px 0">${esc(case_type)}</td></tr>
      </table>
      <h3 style="margin:20px 0 8px;font-size:14px;color:#666;text-transform:uppercase;letter-spacing:0.05em">Summary</h3>
      <div style="white-space:pre-wrap;padding:12px;background:#f7f5f1;border-left:3px solid #b58a3a;font-size:14px">${esc(summary)}</div>
      <p style="margin-top:24px;font-size:12px;color:#888">Reply directly to this email to respond to ${esc(name)}.</p>
    </div>
  `;

  const adminText =
`New Case Review Request

Name: ${name}
Firm: ${firm}
Email: ${email}
Phone: ${phone}
Case type: ${case_type}

Summary:
${summary}

Reply to this email to respond directly to ${name}.`;

  const confirmHtml = `
    <div style="font-family:Georgia,serif;color:#111;line-height:1.6;max-width:560px">
      <p>Dear ${esc(name)},</p>
      <p>Thank you for reaching out to Gulf Coast Clinical Consulting. We have received your case review request and Dr. Littles will respond personally within one business day with a scoping recommendation and next steps.</p>
      <p>For your records, here is a summary of what you submitted:</p>
      <div style="padding:12px;background:#f7f5f1;border-left:3px solid #b58a3a;font-size:14px">
        <p style="margin:0 0 6px"><strong>Case type:</strong> ${esc(case_type)}</p>
        <p style="margin:0;white-space:pre-wrap">${esc(summary)}</p>
      </div>
      <p>If your inquiry is time-sensitive, you can reach us directly at
        <a href="mailto:LittlesLNC@gulfcoastclinicalconsulting.com">LittlesLNC@gulfcoastclinicalconsulting.com</a>.
      </p>
      <p style="margin-top:24px">— Gulf Coast Clinical Consulting</p>
      <p style="font-size:12px;color:#888;margin-top:24px">This message confirms receipt of your submission. It does not create an attorney–consultant engagement.</p>
    </div>
  `;

  try {
    await resend.emails.send({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to: [TO_EMAIL],
      replyTo: email,
      subject,
      html: adminHtml,
      text: adminText,
    });
  } catch (err) {
    console.error('Resend admin send failed', err);
    return res.status(502).json({ error: 'Could not deliver your request. Please try again or email us directly.' });
  }

  try {
    await resend.emails.send({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to: [email],
      replyTo: TO_EMAIL,
      subject: 'We received your case review request',
      html: confirmHtml,
    });
  } catch (err) {
    console.error('Resend confirmation send failed (non-fatal)', err);
  }

  return res.status(200).json({ ok: true });
}
