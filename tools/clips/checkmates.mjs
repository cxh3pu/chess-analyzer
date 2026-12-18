// GM Papi's basic checkmates not covered by the endgame drills' clips: the
// ladder (two rooks) and the two bishops. Both lines are Stockfish's own
// (depth 30, forced mate). Moves without a comment are just read out.

const line = (sans, notes) => sans.split(" ").map((s, i) => [s, notes[i] ?? null, notes[`a${i}`] ?? null]);

export const CHECKMATES = [
  {
    id: "ladder",
    name: "The ladder mate",
    side: "w",
    play: true,
    intro: "Two rooks against a lone king is the easiest mate there is. The rooks take turns, like climbing a ladder: one cuts the king off, the other checks, and the king is pushed back one row at a time.",
    fen: "8/8/8/4k3/8/8/8/RR2K3 w - - 0 1",
    setup: "You don't even need your king. Just remember: one rook guards a row, the other checks on the next one.",
    moves: line("Rb5+ Kd6 Ra6+ Kc7 Rh5 Kb7 Rf6 Kc7 Rh7+ Kb8 Rf8#", {
      0: "Rook b5, check. The king must leave the fifth rank.",
      a0: [["b5", "h5"]],
      2: "Rook a6, check. Now it has to leave the sixth.",
      a2: [["a6", "h6"]],
      4: "The king is coming to attack your rooks. So swing them to the far side: rook h5.",
      6: "And rook f6, out of reach, still guarding the sixth rank.",
      8: "Rook h7, check. Back to the seventh.",
      10: "Rook f8. Checkmate! Up the ladder, one rank at a time.",
    }),
    tips: [
      "One rook cuts the king off, the other checks on the next rank. Then swap.",
      "If the king comes close to your rooks, move them to the far side of the board.",
      "With a queen and rook it works the same way, only faster.",
    ],
  },
  {
    id: "kbb",
    name: "Two bishops checkmate",
    side: "w",
    play: true,
    intro: "Two bishops can force mate, but only in a corner. The bishops work side by side to build a wall, and your king pushes the enemy king towards the corner.",
    fen: "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1",
    setup: "First, bring your king to the centre. The bishops can't do it alone.",
    moves: line("Kd2 Ke4 Kc3 Kd5 Bd3 Kc5 Be3+ Kc6 Kc4 Kd6 Bf4+ Ke6 Kd4 Kf7 Kd5 Kf6 Kd6 Kf7 Bg5 Kf8 Ke6 Kg7 Bc2 Kf8 Bg6 Kg8 Bf7+ Kg7 Bc1 Kh7 Kf6 Kh8 Bf4 Kh7 Be6 Kh8 Kf7 Kh7 Bf5+ Kh8 Be5#", {
      0: "King d2. Your king goes to the middle first.",
      4: "Bishop d3. Now the bishops start building the wall.",
      6: "Bishop e3, check. The two bishops side by side make a barrier the king can't cross.",
      a6: [["e3", "c5"], ["d3", "f5"]],
      10: "Bishop f4, check. The wall moves forward.",
      12: "Your king follows, keeping the opposition.",
      18: "Bishop g5 takes away more squares. The king is being pushed to the h8 corner.",
      22: "A quiet bishop move. Careful: every move, check the black king still has a square, or it's stalemate.",
      26: "Bishop f7, check. Into the corner.",
      30: "King f6. Your king closes the door.",
      36: "King f7. Now the king can only shuffle between h7 and h8.",
      38: "Bishop f5, check.",
      40: "Bishop e5. Checkmate in the corner!",
    }),
    tips: [
      "Bring your king to the centre first.",
      "Keep the bishops side by side: together they make a wall.",
      "You can only mate in a corner. And watch for stalemate when the king has one or two squares left.",
    ],
  },
];
