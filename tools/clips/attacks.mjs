// GM Papi's attacking lessons: how to go after the enemy king. Every key move
// is Stockfish's top choice (the rook lift within 0.05 of it), checked at
// depth 18. Same format as tactics.mjs.

export const ATTACKS = [
  {
    id: "greek-gift",
    name: "The Greek gift",
    side: "w",
    intro: "The Greek gift is the oldest king attack there is: a bishop sacrifice on h7. It works when three things line up: a bishop aiming at h7, a knight that can jump to g5, and a queen that can reach h5.",
    fen: "rnbq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 7",
    setup: "Check the three things. Bishop d3 hits h7. The knight on f3 can go to g5. The queen can reach h5. And Black's knight has left f6, so nothing defends h7.",
    arrows: [["d3", "h7"], ["f3", "g5"], ["d1", "h5"]],
    moves: [
      ["Bxh7+", "Bishop takes h7, check! The gift.", [["d3", "h7"]]],
      ["Kxh7", "Black takes it."],
      ["Ng5+", "Knight g5, check. Now the king has no good square.", [["g5", "h7"]]],
      ["Kg8", "The king goes back."],
      ["Qh5", "Queen h5. The threat is queen h7, checkmate.", [["h5", "h7"]]],
      ["Qxg5", "Black has to give up the queen for the knight to stop it."],
      ["Bxg5", "Bishop takes the queen. You gave a bishop and won a queen."],
    ],
    tips: [
      "Before sacrificing, check all three: bishop on h7, knight to g5, queen to h5.",
      "It works best with a pawn on e5, which keeps Black's knight away from f6.",
      "If Black's king can run safely to g6 or the queen can defend, calculate it. The Greek gift doesn't always work.",
    ],
  },
  {
    id: "pawn-storm",
    name: "Pawn storm",
    side: "w",
    intro: "When the kings have castled on opposite sides, it's a race. Your pawns in front of the enemy king aren't protecting yours, so throw them forward and open lines.",
    fen: "r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/2KR1B1R w - - 0 9",
    setup: "You've castled long, Black short. Your g and h pawns aren't guarding your king, so they can attack. The first target: the knight on f6, the king's best defender.",
    arrows: [["g2", "g4"], ["h2", "h4"]],
    moves: [
      ["g4", "g4. The storm starts. Next, g5 will kick the knight from f6.", [["g4", "g5"]]],
      ["Nxd4", "Black swaps knights in the centre."],
      ["Bxd4", "Bishop takes back, and now it lines up against Black's bishop on g7.", [["d4", "g7"]]],
      ["Qa5", "Black starts their own attack on your king."],
      ["g5", "g5! The knight has to leave f6.", [["g5", "f6"]]],
      ["Nh5", "It goes to the edge, where it does little."],
    ],
    tips: [
      "Opposite-side castling? Push the pawns in front of their king, not yours.",
      "Aim the pawns at the defenders: kick the knight from f6, then open the h-file.",
      "Speed matters more than material. Don't stop to grab a pawn if their attack gets there first.",
    ],
  },
  {
    id: "rook-lift",
    name: "The rook lift",
    side: "w",
    intro: "Rooks are slow to join an attack, because pawns block them. A rook lift fixes that: the rook steps up to the third rank, then swings across towards the king.",
    fen: "r1b2rk1/pp1nqppp/2p1p3/3pP3/3P4/3B1N2/PPP2PPP/R2QR1K1 w - - 0 12",
    setup: "Your rook on e1 isn't doing much behind the pawn. Lift it up, and from e3 it can swing to g3 or h3, right in front of Black's king.",
    arrows: [["e1", "e3"], ["e3", "h3"]],
    moves: [
      ["Re3", "Rook e3, the lift. From here it can swing to g3 or h3.", [["e3", "g3"], ["e3", "h3"]]],
      ["c5", "Black strikes in the centre."],
      ["c3", "c3 holds the centre firm, so the rook can keep its eyes on the king."],
    ],
    tips: [
      "Lift a rook to the third rank when the files in front of it are blocked by your own pawns.",
      "From the third rank it swings across: Rg3 or Rh3, next to your queen and bishop.",
      "Three pieces attacking the king beat two defenders. Count before you go.",
    ],
  },
];
