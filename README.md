# Chess Coach

A voice-guided chess trainer: drag-and-drop board, an 8-session starter course, 32 practice
lessons, and a coach that plays against Stockfish and points out unprotected pieces, missed
mates and missed wins.

- **Website:** `https://<your-github-username>.github.io/chess/`
- **Backend:** FastAPI + Stockfish in Docker on Google Cloud Run
- **Frontend:** React (Vite), `react-chessboard`, `chess.js`, browser speech APIs

## How it works
Stockfish and `python-chess` provide every chess fact (best move, evaluation, threats).
Coaching text is rule-based and written ahead of time, so the coach does not invent chess.
There is no LLM and no model training in this version.

## Run locally
```
cd chess-api && python3.12 -m venv venv && source venv/bin/activate
pip install -r requirements.txt && uvicorn main:app --reload --reload-dir . --reload-exclude "venv/*"
cd chess-web && npm install && npm run dev
```
Requires Stockfish (`brew install stockfish`) and Node 22.

## Limitations
- Plays White only; no accounts (progress is saved in the browser).
- Rule-based notes ignore pins and long exchanges, so they can occasionally be wrong.
- Educational project. Stockfish is GPL v3.
# chess
