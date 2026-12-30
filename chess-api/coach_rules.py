"""Rule-based coaching facts. No engine and no LLM needed: every note is a certain fact
computed from the board with python-chess. Put this file next to main.py.

pre_move_notes(board)  -> what the student should notice BEFORE moving
post_move_notes(...)   -> what happened because of the move they just made
Each note: {"kind", "priority", "text", "arrow": [from, to] or None}
Higher priority = more important. Notes come back sorted, most important first.
"""
import chess

VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3,
         chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 100}
NAME = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop",
        chess.ROOK: "rook", chess.QUEEN: "queen", chess.KING: "king"}


def _note(kind, priority, text, move=None):
    arrow = None
    if move is not None:
        arrow = [chess.square_name(move.from_square), chess.square_name(move.to_square)]
    return {"kind": kind, "priority": priority, "text": text, "arrow": arrow}


def threatened_pieces(board, color):
    """Pieces of `color` that are attacked and either unprotected or attacked by a cheaper piece."""
    out = []
    for sq, piece in board.piece_map().items():
        if piece.color != color or piece.piece_type == chess.KING:
            continue
        attackers = board.attackers(not color, sq)
        if not attackers:
            continue
        defenders = board.attackers(color, sq)
        cheapest = min(VALUE[board.piece_type_at(a)] for a in attackers)
        if not defenders or cheapest < VALUE[piece.piece_type]:
            out.append((sq, piece))
    return out


def mate_in_one_moves(board):
    found = []
    for m in list(board.legal_moves):
        board.push(m)
        if board.is_checkmate():
            found.append(m)
        board.pop()
    return found


def free_captures(board):
    """Captures that win material: the victim is unprotected, or worth more than the capturer."""
    me = board.turn
    found = []
    for m in list(board.legal_moves):
        if not board.is_capture(m) or board.is_en_passant(m):
            continue
        victim = board.piece_type_at(m.to_square)
        attacker = board.piece_type_at(m.from_square)
        board.push(m)
        defended = board.is_attacked_by(not me, m.to_square)
        board.pop()
        if (not defended) or VALUE[victim] > VALUE[attacker]:
            found.append((VALUE[victim], m))
    found.sort(key=lambda x: -x[0])
    return [m for _, m in found]


def opponent_mate_threat(board):
    """Would the opponent have a checkmate in one if it were their move right now?"""
    if board.is_check():
        return False
    b = board.copy()
    b.push(chess.Move.null())
    return len(mate_in_one_moves(b)) > 0


def undeveloped_minors(board, color):
    squares = [chess.B1, chess.G1, chess.C1, chess.F1] if color else [chess.B8, chess.G8, chess.C8, chess.F8]
    count = 0
    for sq in squares:
        p = board.piece_at(sq)
        if p and p.color == color and p.piece_type in (chess.KNIGHT, chess.BISHOP):
            count += 1
    return count


def _describe(board, items):
    return " and ".join(f"{NAME[p.piece_type]} on {chess.square_name(sq)}" for sq, p in items)


def pre_move_notes(board):
    """Notes for the side to move, before they choose."""
    me = board.turn
    opp = "Black" if me else "White"
    notes = []

    if board.is_check():
        notes.append(_note("in_check", 100,
            "You are in check. You can move the king, capture the attacker, or block. Which will you choose?"))
        return notes

    mates = mate_in_one_moves(board)
    if mates:
        notes.append(_note("mate_available", 95,
            "You have a checkmate in one move. Look at every check you can give. Can you find it?", mates[0]))

    if opponent_mate_threat(board):
        notes.append(_note("mate_threat", 90,
            f"Careful. {opp} is threatening checkmate on the next move. What can you do about it?"))

    hanging = threatened_pieces(board, me)
    if hanging:
        many = len(hanging) > 1
        notes.append(_note("hanging", 85,
            f"Your {_describe(board, hanging)} {'are' if many else 'is'} under attack. "
            f"Can you see how to {'protect them' if many else 'protect it'}, or move out of danger?"))

    free = free_captures(board)
    if free and not mates:
        notes.append(_note("free_piece", 80,
            f"One of {opp}'s pieces can be won. Can you see which one?", free[0]))

    if board.fullmove_number <= 10 and undeveloped_minors(board, me) >= 2:
        notes.append(_note("develop", 30,
            "Try to bring out your knights and bishops before moving other pieces."))

    king_home = board.king(me) in (chess.E1, chess.E8)
    if 4 <= board.fullmove_number <= 14 and board.has_castling_rights(me) and king_home \
            and undeveloped_minors(board, me) <= 1:
        notes.append(_note("castle", 25, "Your pieces are out. Consider castling to keep your king safe."))

    notes.sort(key=lambda n: -n["priority"])
    return notes


def post_move_notes(board_before, move, loss, best_move):
    """Notes about the move the student just made. `board_before` is not modified."""
    b = board_before.copy()
    me = b.turn
    notes = []

    mates = mate_in_one_moves(b)
    free = free_captures(b)
    if mates and move not in mates:
        notes.append(_note("missed_mate", 95,
            f"You missed a checkmate in one: {b.san(mates[0])}. Always check every check you can give.", mates[0]))
    elif free and move not in free and loss >= 100:
        notes.append(_note("missed_win", 85,
            f"You could have won material with {b.san(free[0])}.", free[0]))

    b.push(move)
    hanging = threatened_pieces(b, me)
    if hanging and loss >= 50:
        notes.append(_note("left_hanging", 85,
            f"That move leaves your {_describe(b, hanging)} attacked. Check what is protected before each move."))

    if move == best_move and loss <= 10:
        notes.append(_note("praise", 10, "That was Stockfish's top choice. Well done!"))

    notes.sort(key=lambda n: -n["priority"])
    return notes
