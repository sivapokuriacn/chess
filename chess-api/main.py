import hmac
import json
import os
import shutil
import threading
import time
from collections import defaultdict, deque
from contextlib import contextmanager

import chess
import chess.engine
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from coach_rules import post_move_notes, pre_move_notes

# ---------- optional LLM (the app works without it) ----------
try:
    import anthropic
    llm = anthropic.Anthropic() if os.getenv("ANTHROPIC_API_KEY") else None
except ImportError:
    llm = None
MODEL = "claude-haiku-5-5"

SYSTEM = """You are a warm, encouraging chess coach talking out loud to a student.
Use ONLY the facts in the JSON you are given. Never invent moves, evaluations or tactics.
Speak in 2 or 3 short sentences, plain words, no markdown, no move lists.
If the student made a mistake, say what went wrong, mention the better move, then ask ONE question that makes them think.
If they asked a question, answer it from the facts. If the facts are not enough, say so."""

# ---------- Stockfish ----------
def find_stockfish():
    for p in [shutil.which("stockfish"), "/usr/games/stockfish",
              "/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish"]:
        if p and os.path.exists(p):
            return p
    raise FileNotFoundError("Stockfish not found. Install it (brew locally, apt in Docker).")


STOCKFISH = find_stockfish()


# A public server must not start unlimited Stockfish processes at once.
ENGINE_SLOTS = threading.BoundedSemaphore(int(os.getenv("MAX_ENGINES", "4")))


@contextmanager
def engine(level=None):
    """A private engine per call, so users never share state."""
    with ENGINE_SLOTS:
        e = chess.engine.SimpleEngine.popen_uci(STOCKFISH)
        try:
            opts = {"Threads": 1, "Hash": 16}
            if level is not None:
                opts["Skill Level"] = level
            e.configure(opts)
            yield e
        finally:
            e.quit()


def label(loss):
    if loss <= 30:
        return "Good"
    if loss < 100:
        return "Inaccuracy"
    if loss < 300:
        return "Mistake"
    return "Blunder"


# ---------- plain-English move descriptions ----------
PIECE_NAMES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop",
               chess.ROOK: "rook", chess.QUEEN: "queen", chess.KING: "king"}
LETTERS = {"pawn": "no letter for pawns, just the square", "knight": "N (K is taken by the king)",
           "bishop": "B", "rook": "R", "queen": "Q", "king": "K"}


def describe_move(board, move, detail=False):
    """Plain-English meaning of a move. Call before pushing it.
    detail=True adds the notation lesson (used only by the Explain buttons)."""
    san = board.san(move)
    piece = board.piece_at(move.from_square)
    name = PIECE_NAMES[piece.piece_type]
    frm, to = chess.square_name(move.from_square), chess.square_name(move.to_square)

    if board.is_castling(move):
        side = "kingside" if chess.square_file(move.to_square) > chess.square_file(move.from_square) else "queenside"
        text = f"{san} means castling {side}: the king moves two squares and the rook jumps over it to protect it."
    else:
        text = f"{san} means: move the {name} from {frm} to {to}"
        if board.is_en_passant(move):
            text += ", capturing a pawn en passant"
        elif board.is_capture(move):
            text += f", capturing the {PIECE_NAMES[board.piece_at(move.to_square).piece_type]} (the x in the notation)"
        text += "."
        if move.promotion:
            text += f" The pawn reached the last row and became a {PIECE_NAMES[move.promotion]}."
    if detail:
        text += f" In notation, the {name} is written as {LETTERS[name]}."

    board.push(move)
    if board.is_checkmate():
        text += " This is checkmate (#): the game is over."
    elif board.is_check():
        text += " It gives check (+): the enemy king is attacked and must respond."
    board.pop()
    return text


def short(text):
    return text.split(". ")[0].rstrip(".")


PIECE_WORDS = {"knight": "N", "bishop": "B", "rook": "R", "queen": "Q", "king": "K"}


def parse_spoken(board, text):
    """Turn 'knight f3', 'queen takes d5', 'e 4' or 'castle kingside' into a legal move."""
    t = text.lower().strip().rstrip(".?!")
    if "castl" in t:
        t = "O-O-O" if "queen" in t else "O-O"
    else:
        t = t.replace("pawn", "")
        for w, l in PIECE_WORDS.items():
            t = t.replace(w, l)
        t = t.replace(" takes ", "x").replace(" to ", "").replace(" ", "").replace("-", "")
    for cand in (t, t[:1].upper() + t[1:]):
        try:
            return board.parse_san(cand)
        except ValueError:
            pass
        try:
            m = chess.Move.from_uci(cand)
            if m in board.legal_moves:
                return m
        except ValueError:
            pass
    return None


# ---------- app ----------
app = FastAPI(title="Chess Coach API")

# Requests allowed per IP per minute (POST only). Protects your server's CPU.
RATE_LIMIT = int(os.getenv("RATE_LIMIT_PER_MIN", "90"))
HITS = defaultdict(deque)


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    if request.method == "POST":
        fwd = request.headers.get("x-forwarded-for", "")
        ip = fwd.split(",")[0].strip() or (request.client.host if request.client else "unknown")
        now = time.time()
        q = HITS[ip]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= RATE_LIMIT:
            return JSONResponse({"detail": "Too many requests. Please slow down."}, status_code=429)
        q.append(now)
    return await call_next(request)


# On the server, set ALLOWED_ORIGINS to your website address (comma separated).
EXTRA_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
ALLOWED = ["http://localhost:5173", "http://127.0.0.1:5173",
           "http://localhost:8081", "http://127.0.0.1:8081"] + EXTRA_ORIGINS

# Shared key the website sends as X-API-Key. If unset (local dev), the key check is skipped.
# Note: the key ships in the website's JS, so it deters casual use, not a determined attacker.
API_KEY = os.getenv("API_KEY", "")


@app.middleware("http")
async def require_site(request: Request, call_next):
    # Let CORS preflight and the health check (Cloud Run probes) through.
    if request.method == "OPTIONS" or request.url.path == "/health":
        return await call_next(request)
    origin = request.headers.get("origin", "").rstrip("/")
    if origin not in ALLOWED:
        return JSONResponse({"detail": "Forbidden."}, status_code=403)
    if API_KEY and not hmac.compare_digest(request.headers.get("x-api-key", ""), API_KEY):
        return JSONResponse({"detail": "Forbidden."}, status_code=403)
    return await call_next(request)


# Added last (outermost) so CORS headers are also sent on 403 and 429 responses.
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED,
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)


class PlayRequest(BaseModel):
    fen: str
    move: str            # UCI, e.g. "e2e4" or "e7e8q"
    level: int = 3


class FenRequest(BaseModel):
    fen: str


class ExplainRequest(BaseModel):
    fen: str
    move: str            # UCI


class CoachRequest(BaseModel):
    fen: str
    question: str | None = None
    review: dict | None = None


class OptionsRequest(BaseModel):
    fen: str
    n: int = 3


class WhatIfRequest(BaseModel):
    fen: str
    text: str


def load_board(fen):
    try:
        return chess.Board(fen)
    except ValueError:
        raise HTTPException(422, "Bad position.")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/play")
def play(req: PlayRequest):
    try:
        board = chess.Board(req.fen)
        move = chess.Move.from_uci(req.move)
    except ValueError:
        raise HTTPException(422, "Bad position or move.")
    if move not in board.legal_moves:
        raise HTTPException(422, "Illegal move.")

    mover = board.turn
    board_before = board.copy()
    san = board.san(move)
    with engine() as analyzer:
        info = analyzer.analyse(board, chess.engine.Limit(time=0.2))
        best_move = info["pv"][0]
        best_san = board.san(best_move)
        before = info["score"].pov(mover).score(mate_score=10000)
        board.push(move)
        after = analyzer.analyse(board, chess.engine.Limit(time=0.2))["score"].pov(mover).score(mate_score=10000)
    loss = max(0, before - after)
    notes = post_move_notes(board_before, move, loss, best_move)

    reply = None
    if not board.is_game_over():
        with engine(req.level) as opp:
            m = opp.play(board, chess.engine.Limit(time=0.3)).move
        reply = {"san": board.san(m), "uci": m.uci()}
        board.push(m)

    return {
        "fen": board.fen(),
        "review": {"san": san, "best": best_san, "loss": loss, "label": label(loss)},
        "engine_move": reply,
        "notes": notes,
        "game_over": board.is_game_over(),
        "result": board.result() if board.is_game_over() else None,
    }


@app.post("/premove")
def premove(req: FenRequest):
    board = load_board(req.fen)
    if board.is_game_over():
        return {"notes": []}
    return {"notes": pre_move_notes(board)}


@app.post("/explain-move")
def explain_move(req: ExplainRequest):
    board = load_board(req.fen)
    try:
        move = chess.Move.from_uci(req.move)
    except ValueError:
        raise HTTPException(422, "Bad move.")
    if move not in board.legal_moves:
        raise HTTPException(422, "Illegal move.")
    return {"text": describe_move(board, move, detail=True)}


@app.post("/hint")
def hint(req: FenRequest):
    board = load_board(req.fen)
    if board.is_game_over():
        raise HTTPException(422, "Game is over.")
    with engine() as a:
        best = a.analyse(board, chess.engine.Limit(time=0.3))["pv"][0]
    return {"from": chess.square_name(best.from_square), "to": chess.square_name(best.to_square),
            "text": "Stockfish suggests: " + short(describe_move(board, best)) + "."}


@app.post("/options")
def options(req: OptionsRequest):
    board = load_board(req.fen)
    if board.is_game_over():
        raise HTTPException(422, "Game is over.")
    with engine() as a:
        infos = a.analyse(board, chess.engine.Limit(time=0.4), multipv=max(1, min(req.n, 5)))
    out = []
    for info in infos:
        mv = info["pv"][0]
        out.append({
            "uci": mv.uci(), "san": board.san(mv),
            "score": info["score"].pov(board.turn).score(mate_score=10000),
            "meaning": short(describe_move(board, mv)),
        })
    text = f"Best choice: {out[0]['meaning']}, rated {out[0]['score'] / 100:+.1f}."
    if len(out) > 1:
        text += " Also good: " + ", ".join(o["san"] for o in out[1:]) + "."
    return {"options": out, "text": text}


@app.post("/whatif")
def whatif(req: WhatIfRequest):
    board = load_board(req.fen)
    move = parse_spoken(board, req.text)
    if move is None:
        return {"text": "I could not find that move in this position. Try saying it like knight f 3, or e 4."}
    mover = board.turn
    start = board.copy()
    with engine() as a:
        info = a.analyse(board, chess.engine.Limit(time=0.3))
        best = info["pv"][0]
        before = info["score"].pov(mover).score(mate_score=10000)
        meaning = short(describe_move(board, move))
        board.push(move)
        reply_info = None if board.is_game_over() else a.analyse(board, chess.engine.Limit(time=0.3))
    if reply_info:
        after = reply_info["score"].pov(mover).score(mate_score=10000)
    else:
        after = 10000 if board.is_checkmate() else 0
    loss = max(0, before - after)
    text = f"{meaning}. Stockfish calls that {label(loss).lower()}."
    if loss > 30:
        text += f" A better move was {start.san(best)}."
    return {"text": text}


@app.post("/threats")
def threats(req: FenRequest):
    board = load_board(req.fen)
    if board.is_check():
        return {"text": "You are in check. You must deal with that first."}
    me = board.turn
    hanging = []
    for sq, p in board.piece_map().items():
        if p.color == me and p.piece_type != chess.KING:
            if board.is_attacked_by(not me, sq) and not board.is_attacked_by(me, sq):
                hanging.append(f"{PIECE_NAMES[p.piece_type]} on {chess.square_name(sq)}")
    b = board.copy()
    b.push(chess.Move.null())
    with engine() as a:
        opp = a.analyse(b, chess.engine.Limit(time=0.3))["pv"][0]
    text = "If it were the opponent's turn, their strongest move would be: " + short(describe_move(b, opp)) + "."
    if hanging:
        text = "Careful, these pieces of yours are attacked and unprotected: " + ", ".join(hanging) + ". " + text
    return {"text": text}


@app.post("/coach")
def coach(req: CoachRequest):
    board = load_board(req.fen)
    with engine() as a:
        info = a.analyse(board, chess.engine.Limit(time=0.3))
    best = board.san(info["pv"][0])
    score = info["score"].pov(board.turn).score(mate_score=10000)
    facts = {
        "side_to_move": "White" if board.turn else "Black",
        "stockfish_best_move": best,
        "eval_for_side_to_move_centipawns": score,
        "student_move_review": req.review,
        "student_question": req.question,
    }
    if llm:
        try:
            m = llm.messages.create(
                model=MODEL, max_tokens=200, system=SYSTEM,
                messages=[{"role": "user", "content": json.dumps(facts)}],
            )
            return {"text": m.content[0].text}
        except Exception:
            pass  # fall back to the templates below
    if req.review:
        r = req.review
        return {"text": f"{r['san']} was {r['label'].lower()}. Stockfish preferred {r['best']}. Why do you think that move is stronger?"}
    if req.question:
        return {"text": "I can explain how each piece moves, check, checkmate, castling, en passant and promotion. "
                        "You can also ask what your options are, what the threats are, or what if you play a move."}
    return {"text": f"Stockfish suggests {best} here."}
