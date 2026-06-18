# Briefly — Product Requirements (Living)

## Original Problem Statement
User shared a Flask AI chat application (`Briefly`) with auth, conversations, Gemini-powered chat with RAG, and a Document Analyzer. Requested:
1. Make UI more modern.
2. Mobile responsive.
3. Auto-create conversation when user sends first message after login.
4. Fix Document Analyzer search highlight (raw `<span>` tags were showing as text instead of being rendered).
5. NEW feature: **Document Maker** — generate real downloadable files (docx, xlsx, pdf, pptx, txt, md) for: bill/invoice, resume, project architecture, school/college project, thesis, etc. Use Python libraries (no LLM round-trip for the file build itself).

### Follow-up requests (Jan 2026):
6. Stream Gemini responses via SSE; full markdown rendering on assistant bubbles.
7. Chat bubble redesign: user messages on the right (with their name + avatar + timestamp), AI on the left (with "AI" label + avatar + timestamp).
8. Date dividers in the middle of the chat: "Today" / "Yesterday" / "Day before yesterday" / weekday / formatted date.
9. Drag-and-drop file upload on the Document Analyzer.
10. Persistent Document Analyzer history (saved documents in the sidebar; clicking opens without re-uploading).

## Architecture
- **Backend (`/app/backend`, port 8001)** — Flask app (`app_flask.py`) wrapped as ASGI via `a2wsgi` and served by `uvicorn server:app` (supervisor). SQLite storage in `src/chat_app.db`.
- **Frontend (`/app/frontend`, port 3000)** — Static HTML/CSS/JS served by `serve` (Node). Calls `/api/*` which is routed to Flask by the Kubernetes ingress. No build step.
- **LLM** — Google Gemini (`gemini-2.5-flash`) via `google-genai`. Streaming via `client.models.generate_content_stream(...)`.

## Implemented (Jan 2026)
- Modernised UI: dark theme + emerald accent + Fraunces (display) / Manrope (sans) / JetBrains Mono fonts. Glow welcome, pill buttons, animated composer, chip prompts.
- Mobile responsive: collapsible sidebar with backdrop, grid reflow, tighter spacing.
- Auto-create conversation on first message.
- Search highlight rebuilt using DOM text-node walking (no more visible `<span>` text).
- **Document Maker**: 11 doc types × 6 formats (`docx`, `pdf`, `xlsx`, `pptx`, `txt`, `md`) using `python-docx`, `reportlab`, `openpyxl`, `python-pptx`.
- **SSE chat streaming** at `/api/chat/stream` — server emits `meta` → multiple `delta` → `done`/`error` events. The client uses `fetch` + `ReadableStream` to consume.
- **Markdown rendering** for AI messages via `marked.js` + `DOMPurify` (cdnjs). Includes headings, lists, blockquotes, tables, fenced code blocks (auto-hydrated with copy buttons), inline code, bold/italic, links.
- **New chat bubble layout**:
  - User messages right-aligned with user name (from profile) + initial avatar + timestamp.
  - AI messages left-aligned with "AI" label + sparkle avatar + timestamp.
  - Date dividers ("Today" / "Yesterday" / "Day before yesterday" / weekday for <7 days / formatted date for older).
- **Document Analyzer**:
  - Drag-and-drop on the upload zone with visual feedback.
  - Persistent history: every analyzed doc is saved (`analyzed_documents` table) and listed in the sidebar under "Documents". Clicking opens it without re-uploading.
  - Delete from history with the trash icon.

## Files of Interest
- `backend/app_flask.py` — All routes (auth, conversations, chat, SSE chat, analyzer, document maker, documents history).
- `backend/server.py` — ASGI shim for uvicorn.
- `backend/src/database.py` — SQLite helpers; `analyzed_documents` table added.
- `backend/src/rag_system.py`, `backend/src/simple_responses.json` — Original user files.
- `frontend/public/index.html` — Modern UI markup (3-pane: chat / analyzer / maker) + marked.js + DOMPurify.
- `frontend/public/static/css/style.css` — Theme + responsive rules + new bubble layout.
- `frontend/public/static/js/main.js` — All client logic (ChatApp class) including SSE consumption, markdown rendering, drag-drop, document history.

## Next / Backlog
- P1: Drag-and-drop visual preview thumbnail before upload.
- P2: Streamed responses to also surface token-level latency metrics.
- P2: Multi-template resumes (different visual styles for the same data).
- P2: Share preview link for generated documents.

## Notes for Future Sessions
- reCAPTCHA secret is real (user-provided). For dev/preview testing, set `DEBUG=True` in `backend/.env` and submit `recaptcha_response=dev-bypass` — server skips verification only in that case.
- Supervisor's command lines are READ-ONLY. The frontend supervisor program runs `yarn start`, which invokes `serve -s public -l tcp://0.0.0.0:3000` (defined in `frontend/package.json`).
- Gemini free tier has a 20 req/day cap; if streaming returns a 429 error event, that's the quota.
