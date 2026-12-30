// Answers to general rules questions. Order matters: more specific topics come first.
const TOPICS = [
  { keys: ["en passant"], text: "En passant is a special pawn capture. If an enemy pawn moves two squares and lands right beside your pawn, you may capture it as if it had moved only one square. You must do it immediately, on the very next move." },
  { keys: ["castl"], text: "Castling moves your king two squares toward a rook, and the rook jumps to the other side of the king. It protects your king and activates the rook. You can castle only if neither piece has moved, the squares between them are empty, and the king is not in check or passing through check." },
  { keys: ["promot"], text: "When a pawn reaches the far end of the board, it must become another piece. Almost everyone chooses a queen, because she is the strongest." },
  { keys: ["stalemate"], text: "Stalemate is a draw. It happens when the player to move has no legal move, but is not in check." },
  { keys: ["checkmate", "check mate", "mate"], text: "Checkmate means the king is in check and cannot escape by moving, capturing the attacker, or blocking. The game ends and the side giving checkmate wins." },
  { keys: ["check"], text: "Check means the king is under attack. You must fix it immediately by moving the king, capturing the attacking piece, or blocking the attack with another piece." },
  { keys: ["fork"], text: "A fork is one piece attacking two or more enemy pieces at the same time. Knights are especially good at it." },
  { keys: ["pin"], text: "A pin freezes a piece because moving it would expose a more valuable piece behind it, often the king." },
  { keys: ["skewer"], text: "A skewer attacks a valuable piece that must move, which exposes a less valuable piece behind it." },
  { keys: ["notation", "nf3", "algebraic", "read a move"], text: "In move notation, a capital letter is the piece: N for knight, B for bishop, R for rook, Q for queen, K for king. Pawns have no letter. After the letter comes the square it moves to. An x means a capture, a plus means check, and a hash means checkmate. So Knight f 3 means a knight moves to f 3." },
  { keys: ["value", "worth", "points"], text: "A pawn is worth one point, a knight and a bishop about three, a rook five, and the queen nine. The king cannot be traded." },
  { keys: ["opening", "start the game", "begin"], text: "In the opening, control the center with pawns, develop your knights and bishops, and castle early to protect your king. Avoid moving the queen out too soon." },
  { keys: ["pawn"], text: "A pawn moves straight forward one square. From its starting square it may move two. It captures one square diagonally forward. It can never move backward." },
  { keys: ["knight", "horse"], text: "The knight moves in an L shape: two squares in one direction and one square sideways. It is the only piece that can jump over other pieces." },
  { keys: ["bishop"], text: "The bishop slides any number of squares along a diagonal. It always stays on the same color of square." },
  { keys: ["rook"], text: "The rook slides any number of squares in a straight line: forward, backward, left or right." },
  { keys: ["queen"], text: "The queen is the strongest piece. She slides any number of squares in a straight line or along a diagonal, like a rook and a bishop combined." },
  { keys: ["king"], text: "The king moves one square in any direction: forward, backward, sideways or diagonally. He can never move into check, and he can never stand next to the enemy king." },
  { keys: ["file", "rank", "square name", "board"], text: "The board has eight columns called files, lettered a to h, and eight rows called ranks, numbered one to eight. A square's name is its file letter plus its rank number, like e 4." },
];

export function answerLocally(question) {
  const q = question.toLowerCase();
  const hit = TOPICS.find((t) => t.keys.some((k) => q.includes(k)));
  return hit ? hit.text : null;
}
