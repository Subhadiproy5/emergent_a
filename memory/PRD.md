# Briefly — Product Requirements (Living)

## Original Problem Statement
User shared a Flask AI chat application (`Briefly`) with auth, conversations, Gemini-powered chat with RAG, and a Document Analyzer. Requested:
1. Make UI more modern.
2. Mobile responsive.
3. Auto-create conversation when user sends first message after login.
4. Fix Document Analyzer search highlight (raw `<span>` tags were showing as text instead of being rendered).
5. NEW feature: **Document Maker** — generate real downloadable files (docx, xlsx, pdf, pptx, txt, md) for: bill/invoice, resume, project architecture, school/college project, thesis, etc. Use Python libraries (no LLM round-trip for the file build itself).

## Architecture
- **Backend (`/app/backend`, port 8001)** — Flask app (`app_flask.py`) wrapped as ASGI via `a2wsgi` and served by `uvicorn server:app` (supervisor). SQLite storage in `src/chat_app.db`.
- **Frontend (`/app/frontend`, port 3000)** — Static HTML/CSS/JS served by `serve` (Node). Calls `/api/*` which is routed to Flask by the Kubernetes ingress. No build step.
- **LLM** — Google Gemini (`gemini-2.5-flash`) via `google-genai`.

## Implemented (Jan 2026)
- Modernised UI: dark theme + emerald accent + Fraunces (display) / Manrope (sans) / JetBrains Mono fonts. Glow welcome, pill buttons, animated composer, chip prompts.
- Mobile responsive: collapsible sidebar with backdrop, grid reflow, tighter spacing.
- Auto-create conversation on first message (server-side: `/api/chat` accepts requests without `conversation_id` and creates one using the first 50 chars of the message as title; returns `conversation_id`).
- Search highlight fix: highlight is now applied via DOM text-node walking after the formatter has escaped HTML — so `<span class="search-highlight">` is rendered as real elements, never as text.
- **Document Maker** (NEW):
  - Types: bill/invoice, resume, project architecture, school project, college project, thesis, report, letter, meeting minutes, business plan, custom.
  - Formats: `docx` (python-docx), `pdf` (reportlab), `xlsx` (openpyxl), `pptx` (python-pptx), `txt`, `md`.
  - Endpoints: `GET /api/document-maker/types`, `POST /api/document-maker/generate` (returns the file as a download).
  - LLM is only used optionally to expand a short brief into longer prose — file building is pure Python.

## Files of Interest
- `backend/app_flask.py` — All routes, document builders.
- `backend/server.py` — ASGI shim for uvicorn.
- `backend/src/database.py`, `backend/src/rag_system.py`, `backend/src/simple_responses.json` — Original user files (preserved as-is).
- `frontend/public/index.html` — Modern UI markup (3-pane: chat / analyzer / maker views).
- `frontend/public/static/css/style.css` — Theme + responsive rules.
- `frontend/public/static/js/main.js` — All client logic (ChatApp class).

## Next / Backlog
- P1: Persist Document Maker entries to a "Recent documents" list per user.
- P1: Drag-and-drop file upload on the Analyzer.
- P2: Streamed Gemini responses (server-sent events).
- P2: Markdown rendering for assistant messages (currently only inline code + line breaks).
- P2: Resume templates (multiple visual styles for the same data).

## Notes for Future Sessions
- reCAPTCHA secret is real (user-provided). For dev/preview testing, set `DEBUG=True` in `backend/.env` and submit `recaptcha_response=dev-bypass` — server skips verification only in that case.
- Supervisor's command lines are READ-ONLY. The frontend supervisor program runs `yarn start`, which invokes `serve -s public -l tcp://0.0.0.0:3000` (defined in `frontend/package.json`).
