ULTRON — replacement build
This package contains a new frontend and Cloudflare Worker implementation for the ULTRON project.
Files
index.html — app structure, ULTRON robot-face mark, composer and dialogs.
styles.css — responsive purple interface, dark/light themes.
app.js — chat UI, streaming client, file extraction, local history, folders, saved prompts, tasks, local reminders, voice input/output and exports.
worker.js — Cloudflare Worker API for AI chat, web research, image generation and weather.
logo.svg — ULTRON robot-face favicon and identity mark.
wrangler.toml — optional Wrangler configuration with the Workers AI binding.
GitHub Pages
Replace the repository's index.html, styles.css, and app.js with these three files.
Commit and push the changes.
The frontend is configured to call https://ultron-api.zaiduu1911.workers.dev.
The allowed frontend origin is https://mdzaidansari787.github.io.
Cloudflare Worker
Open the existing ultron-api Worker.
Add or confirm the Workers AI binding named AI.
Replace the Worker script with the complete contents of worker.js and deploy it.
Ensure the Worker route/domain remains https://ultron-api.zaiduu1911.workers.dev.
Optional: add TAVILY_API_KEY as a Secret in Worker Settings → Variables and Secrets. Do not put this key in GitHub or in app.js.
Keep ALLOWED_ORIGIN set to https://mdzaidansari787.github.io if using a different Pages domain, update it to that exact origin.
wrangler.toml is optional if you deploy from the dashboard. It configures the AI binding and allowed frontend origin for Wrangler deployments.
Features included
Streaming AI chat with Gemma 4, GLM fast model and GPT-OSS reasoning model options.
Separate Think toggle, assistant modes, custom instructions, selectable personality and answer length.
Web search and source links through Tavily when TAVILY_API_KEY is configured; Research mode uses Tavily's advanced search depth.
Image understanding using Gemma 4 vision input.
Image generation using Cloudflare Workers AI FLUX.1 schnell.
PDF text extraction, DOCX text extraction, TXT/MD/CSV/JSON reading and image attachments. PDF/DOCX parsing happens in the browser.
Browser speech recognition and speech synthesis. Voice availability depends on the browser and installed system voices.
Local chat history/search, folders, saved prompts, JSON export and Markdown chat export.
Local tasks and local reminders. A reminder alert only fires while the app tab is open.
Weather lookup by city or browser location using Open-Meteo.
Responsive layout and dark/light theme.
Features that need additional infrastructure
This is a GitHub Pages + Worker deployment, not a full account platform. Secure sign-in, cross-device history sync, multiple managed user accounts, server-side long-term memory, external plugin integrations, always-on wake-word listening and reminders that fire while the page is closed are not included. Those need an authentication provider, database/sync design, third-party integrations and/or platform push infrastructure. The memory field in Settings is stored only in this browser. The Worker endpoint is still a public API; the Origin allow-list is not user authentication and does not stop direct server-to-server calls. Add Cloudflare rate limiting or an authenticated access layer before treating it as a private multi-user service.
Web search and research are unavailable until the Tavily secret is set. Workers AI and image generation may incur usage charges under the connected Cloudflare account. Check your account's current pricing and limits before enabling paid models.
Quick commands
/weather Ranchi — weather for a named city.
/weather — use browser location permission for current weather.
/news topic — research recent reports about a topic (requires Tavily).
Quick checks after deployment
Open https://ultron-api.zaiduu1911.workers.dev/api/health. The JSON should show ok: true and ai: true.
Open the GitHub Pages site. The top status should change to AI online or Worker online.
Send a short chat prompt.
Test Web only after adding the Tavily secret.
Test image generation using the Image control.
No API secret belongs in the frontend files or GitHub repository.