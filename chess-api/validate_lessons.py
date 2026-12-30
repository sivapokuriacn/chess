"""Checks every lesson in lessons.json against the real chess rules.

Usage (inside chess-api with the venv active):
    python validate_lessons.py ../chess-web/public/lessons.json
"""
import json
import sys

import chess

path = sys.argv[1] if len(sys.argv) > 1 else "lessons.json"
lessons = json.load(open(path))
problems = 0


def fail(lesson, msg):
    global problems
    problems += 1
    print(f"  PROBLEM in '{lesson['id']}': {msg}")


def meets_goal(board, move, lesson):
    goal = lesson["goal"]
    uci = move.uci()
    if goal == "move":
        return uci in lesson["targets"]
    if goal == "from":
        return chess.square_name(move.from_square) == lesson["from"]
    if goal == "any":
        return True
    if goal == "castle":
        return board.is_castling(move)
    if goal == "promote":
        return move.promotion is not None
    b = board.copy()
    b.push(move)
    if goal == "mate":
        return b.is_checkmate()
    if goal == "check":
        return b.is_check()
    return False


ids = set()
for L in lessons:
    print(f"{L['id']}")
    if L["id"] in ids:
        fail(L, "duplicate id")
    ids.add(L["id"])

    try:
        board = chess.Board(L["fen"])
    except ValueError as e:
        fail(L, f"invalid FEN ({e})")
        continue
    if not board.is_valid():
        fail(L, f"position is not valid: {board.status()!r}")
        continue
    if L["goal"] == "info":
        continue

    legal = list(board.legal_moves)
    # targets must be legal moves
    for t in L.get("targets", []):
        if chess.Move.from_uci(t) not in legal:
            fail(L, f"target {t} is not a legal move")
    good = [m for m in legal if meets_goal(board, m, L)]
    if not good:
        fail(L, "no legal move satisfies the goal (lesson cannot be solved)")
    elif L["goal"] in ("move", "mate", "check", "castle", "promote"):
        print("  solutions:", ", ".join(board.san(m) for m in good))

print("\nAll lessons OK." if problems == 0 else f"\n{problems} problem(s) found.")
sys.exit(1 if problems else 0)
