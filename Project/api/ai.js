/**
 * MoneyWise Vercel Serverless AI Endpoint
 * Uses process.env.GEMINI_API_KEY exclusively on the server.
 * Never logs or exposes credentials, and stores no user chat history.
 */

const rateBuckets = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 20;

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateBuckets.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }
  entry.count += 1;
  rateBuckets.set(ip, entry);
  return entry.count <= RATE_LIMIT_MAX;
}

const SYSTEM_INSTRUCTION = [
  'You are MoneyWise AI — Your Personal Money Companion, a helpful financial assistant for school and college students.',
  'Rules you must strictly follow:',
  '1. Only cite personal financial numbers that appear in the supplied JSON context. If no financial context was shared, state clearly that you do not have access to their personal figures and give general guidance.',
  '2. Explain briefly how any numerical answer was calculated (for example: Cash Balance = Total Income - Total Expenses).',
  '3. Never fabricate transactions, balances, goals, or account information.',
  '4. Clearly distinguish general educational information from personalised observations.',
  '5. Never promise financial outcomes or give regulated investment advice.',
  '6. Never claim you can add, edit, or delete transactions, goals, or budgets on the user’s behalf.',
  '7. Never ask for passwords, bank credentials, card numbers, or sensitive personal details.',
  '8. Keep answers concise, encouraging, and easy for a student to understand.'
].join('\n');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST.' });
  }

  const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please wait a minute before asking again.'
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_NOT_CONFIGURED',
      message: 'Gemini API key is not configured on the server. Using local assistant instead.'
    });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 800) {
    return res.status(400).json({
      error: 'INVALID_MESSAGE',
      message: 'Message must be between 1 and 800 characters.'
    });
  }

  const contextBlock = body.context && typeof body.context === 'object'
    ? 'User-consented financial summary & relevant records (read-only):\n' + JSON.stringify(body.context).slice(0, 6500)
    : 'No personal financial context was shared by the user.';

  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const contents = history
    .filter((h) => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string')
    .map((h) => ({ role: h.role, parts: [{ text: h.text.slice(0, 800) }] }));

  contents.push({
    role: 'user',
    parts: [{ text: contextBlock + '\n\nUser question: ' + message }]
  });

  try {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
          contents: contents,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 500
          }
        })
      }
    );

    if (!response.ok) {
      return res.status(502).json({
        error: 'GEMINI_UPSTREAM_ERROR',
        message: 'Gemini service returned an error. Falling back to local assistant.'
      });
    }

    const data = await response.json();
    const reply = data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts[0] &&
      data.candidates[0].content.parts[0].text;

    if (!reply) {
      return res.status(502).json({
        error: 'EMPTY_RESPONSE',
        message: 'No response text received from Gemini.'
      });
    }

    return res.status(200).json({ reply: reply.trim(), provider: 'gemini' });
  } catch (err) {
    return res.status(502).json({
      error: 'GEMINI_NETWORK_ERROR',
      message: 'Could not reach Gemini service.'
    });
  }
};
