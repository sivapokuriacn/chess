import { useEffect } from "react";

const box = { marginTop: 12, padding: 12, background: "#fff8e6", borderRadius: 6, color: "#222", fontSize: 14, lineHeight: 1.5 };

// Spoken version: notation written out in words so the browser voice reads it correctly.
const SPOKEN = `The board has eight columns, called files, lettered a to h from left to right.
It has eight rows, called ranks, numbered one to eight, from White's side to Black's.
A square's name is its file plus its rank. For example, e 4 is the e file, fourth rank.
The pawn moves forward one square, or two from its start, and captures diagonally.
The knight jumps in an L shape and can hop over pieces.
The bishop slides diagonally. The rook slides in straight lines.
The queen slides like a rook and a bishop combined. The king moves one square in any direction.
To read a move: the letter is the piece, and the rest is the square it goes to.
Knight f 3 means a knight moves to f 3. Pawn moves have no letter, so e 4 means a pawn moves to e 4.
An x means a capture, a plus sign means check, and a hash sign means checkmate.
O dash O means castling kingside.`;

export default function Basics({ onClose, onSpeak, onStop }) {
  // Read the panel aloud as soon as it opens (the click that opened it counts as the user gesture).
  useEffect(() => {
    onSpeak(SPOKEN);
    return () => onStop();
  }, []);

  return (
    <div style={box}>
      <b>The board</b>
      <p>The board has 8 columns, called <b>files</b>, labeled <b>a to h</b> from left to right (from White's side).
      It has 8 rows, called <b>ranks</b>, numbered <b>1 to 8</b> from White's side to Black's.
      A square's name is its file plus its rank: <b>e4</b> is the e-file, fourth rank. White starts on ranks 1 and 2, Black on ranks 7 and 8.</p>

      <b>The pieces</b>
      <ul>
        <li><b>Pawn:</b> moves forward one square (two from its start), captures diagonally. No letter in notation.</li>
        <li><b>Knight (N):</b> jumps in an L shape and can hop over pieces.</li>
        <li><b>Bishop (B):</b> slides diagonally.</li>
        <li><b>Rook (R):</b> slides in straight lines, along files and ranks.</li>
        <li><b>Queen (Q):</b> slides like a rook and a bishop combined.</li>
        <li><b>King (K):</b> moves one square in any direction. It must never be left in check.</li>
      </ul>

      <b>Reading moves</b>
      <ul>
        <li><b>e4</b>: a pawn moves to e4.</li>
        <li><b>Nf3</b>: a knight moves to f3. The letter is the piece, the rest is the destination.</li>
        <li><b>Bxc6</b>: a bishop captures on c6. The <b>x</b> means capture.</li>
        <li><b>exd5</b>: the pawn from the e-file captures on d5.</li>
        <li><b>+</b> is check, <b>#</b> is checkmate.</li>
        <li><b>O-O</b> is castling kingside, <b>O-O-O</b> queenside.</li>
        <li><b>e8=Q</b>: a pawn reaches the last row and becomes a queen.</li>
        <li>When two same pieces can reach a square, a file or rank is added, like <b>Nbd2</b>.</li>
      </ul>

      <button onClick={() => onSpeak(SPOKEN)}>Read aloud</button>{" "}
      <button onClick={onStop}>Stop</button>{" "}
      <button onClick={onClose}>Close</button>
    </div>
  );
}
