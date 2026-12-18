// GM Papi's tactics lessons: one clean example per theme, played out move by
// move. prep.mjs checks every move is legal; check the key move with
// Stockfish before rendering (see README, tools/clips).
//
// moves: [san, what Papi says, arrows to draw after it ([from, to] pairs)].

export const TACTICS = [
  {
    id: "fork",
    name: "The fork",
    theme: "fork",
    side: "w",
    intro: "A fork is one piece attacking two things at once. Your opponent can only save one of them. Knights are the best forkers, because they jump and attack in a ring.",
    fen: "4r1k1/5p1p/8/3N4/8/8/5PPP/6K1 w - - 0 1",
    setup: "White to play. Look at the black king on g8 and the rook on e8. Is there one square that hits both?",
    moves: [
      ["Nf6+", "Knight f6, check! The knight attacks the king on g8 and the rook on e8 at the same time.", [["f6", "g8"], ["f6", "e8"]]],
      ["Kg7", "Black has to move the king out of check. The rook is left behind."],
      ["Nxe8+", "And the knight takes the rook. A whole rook won with one jump."],
    ],
    tips: [
      "Look for squares where your knight would attack the king and a big piece together.",
      "Checks make the best forks, because your opponent has no time to save the other piece.",
      "Queens and pawns fork too: any piece that attacks two things at once.",
    ],
  },
  {
    id: "pin",
    name: "The pin",
    theme: "pin",
    side: "w",
    intro: "A pin is when a piece can't move, because a more valuable piece is standing behind it. If the piece behind is the king, it's not allowed to move at all.",
    fen: "4k3/8/8/4n3/8/8/5PPK/4R3 w - - 0 1",
    setup: "White to play. Your rook on e1 looks through the knight on e5 at the black king on e8. The knight is pinned: it can't move.",
    arrows: [["e1", "e8"]],
    moves: [
      ["f4", "So attack it again! Pawn f4 hits the knight, and the knight can't run away.", [["f4", "e5"]]],
      ["Kd7", "Black steps the king off the file, but it's too late to save the knight."],
      ["fxe5", "f takes e5. A pinned piece is a piece you can attack, and win."],
    ],
    tips: [
      "When a piece is pinned, pile up on it: attack it with something cheaper, like a pawn.",
      "Bishops, rooks and queens make pins. Look along lines and diagonals towards the king and queen.",
      "If you're the one pinned, step the king or queen out of the line before it costs you.",
    ],
  },
  {
    id: "skewer",
    name: "The skewer",
    theme: "skewer",
    side: "w",
    intro: "A skewer is a pin the other way round. You attack a valuable piece, it has to move, and you win the piece standing behind it.",
    fen: "8/7q/8/5k2/8/8/PP2B3/4K3 w - - 0 1",
    setup: "White to play. The black king on f5 and the queen on h7 are on the same diagonal.",
    moves: [
      ["Bd3+", "Bishop d3, check! The king must move out of the way, and that uncovers the queen behind it.", [["d3", "f5"], ["f5", "h7"]]],
      ["Kf4", "The king steps aside."],
      ["Bxh7", "Bishop takes h7. The queen is gone, for free."],
    ],
    tips: [
      "Line up checks on a king that has a queen or rook behind it on the same line.",
      "Kings and queens on the same diagonal or file are a warning sign: look for the skewer.",
    ],
  },
  {
    id: "discovered",
    name: "The discovered attack",
    theme: "discoveredAttack",
    side: "w",
    intro: "A discovered attack happens when one piece moves out of the way and uncovers an attack by the piece behind it. Now two pieces are attacking at once.",
    fen: "3k4/6q1/8/8/3N4/8/1B6/7K w - - 0 1",
    setup: "White to play. Your bishop on b2 is aiming at the queen on g7, but your own knight on d4 is in the way.",
    arrows: [["b2", "g7"]],
    moves: [
      ["Ne6+", "So move the knight, with check! Knight e6 attacks the king, and the bishop now attacks the queen.", [["e6", "d8"], ["b2", "g7"]]],
      ["Kd7", "Black must get out of check first."],
      ["Bxg7", "And the bishop takes the queen."],
    ],
    tips: [
      "Look for your own piece standing between your bishop, rook or queen and an enemy target.",
      "Move the front piece with a threat of its own, best of all a check, and the piece behind does the damage.",
    ],
  },
  {
    id: "back-rank",
    name: "Back-rank mate",
    theme: "backRankMate",
    side: "w",
    intro: "When a king hides behind its own pawns, the back rank can become a trap. A rook or queen arriving on that rank gives checkmate, because the pawns block the escape.",
    fen: "6k1/5ppp/8/8/8/8/2q2PPP/3R2K1 w - - 0 1",
    setup: "White to play. Black's king on g8 is boxed in by its own pawns on f7, g7 and h7. And nothing guards the back rank.",
    moves: [
      ["Rd8#", "Rook d8. Checkmate! The king can't go forward through its own pawns, and the rook covers f8 and h8.", [["d8", "g8"]]],
    ],
    tips: [
      "Before you attack, check your own back rank. One pawn move, like h3, gives your king a way out.",
      "If your opponent's king has no escape square, look for any check on the back rank.",
    ],
  },
];
