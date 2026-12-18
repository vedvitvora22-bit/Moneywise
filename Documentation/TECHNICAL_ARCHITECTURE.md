# MoneyWise — Technical Architecture

## Stack
- **HTML5 & CSS3:** Semantic markup with CSS custom properties (`Project/styles/tokens.css`) and responsive layout rules (`Project/styles/main.css`) supporting `360px`, `390px`, `768px`, `1024px`, and `1440px` viewports.
- **Vanilla JavaScript (Modular IIFE/CommonJS-compatible):**
  - `Project/js/storage.js` — Versioned `localStorage` (`moneywise_data_v1`, `version: 1`), schema validation, local-date future-income rejection, corruption recovery, JSON backup validation, and sample data generator.
  - `Project/js/calculations.js` — Pure accounting functions, goal pace & status calculations, filtering, and monthly budget progress.
  - `Project/js/insights.js` — Rules-based financial observations and recommendations engine across Spending Behaviour, Savings Behaviour, Budget Intelligence, and Personalised Recommendations.
  - `Project/js/challenges.js` — Voluntary Smart Savings Challenges generator and progress calculator tailored to actual user activity.
  - `Project/js/ai.js` — MoneyWise AI client module with explicit user consent gate, question-relevant record retrieval (bounded for large histories), and a deterministic rules-based local assistant that runs entirely in the browser.
  - `Project/api/ai.js` — Separate optional Vercel serverless function for Google Gemini (`gemini-2.5-flash`) using `process.env.GEMINI_API_KEY` exclusively on the server, with per-IP rate limiting and graceful 503 fallback when unconfigured. **Not connected to the frontend; the in-app assistant does not call it.**
  - `Project/js/charts.js` — Theme-aware Chart.js 4.4.3 wrapper with clean chart lifecycle management.
  - `Project/js/ui.js` — Safe DOM builder (`textContent` / `document.createElement`) preventing XSS from user-entered notes or goal names.
  - `Project/js/app.js` — View routing, modal forms, event wiring, and theme persistence.
- **Client Libraries:**
  - `Chart.js` (`4.4.3`) and `Lucide` (`0.460.0`) are bundled locally in `Project/js/lib/` (no network required).
  - Typography uses system font stacks (`system-ui` / `Georgia`); no external font dependency.

## Security & Privacy Decisions
- **XSS Prevention:** All user-provided strings (`note`, `goal.name`, `goal.description`) are rendered via `textContent`, never raw `innerHTML` interpolation.
- **Zero Backend / Zero Secrets:** No API keys, no external databases, no authentication, and no telemetry.
- **Corrupted Storage Recovery:** `Storage.loadState()` wraps `JSON.parse` in `try/catch` and sanitizes every record, safely reinitializing if storage is corrupted.
