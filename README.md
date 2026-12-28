# Chess Engine Web

Play chess in your browser against an engine written from scratch in C++17. Everything runs on your own computer, with no extra libraries or frameworks.

![The board during a game, with move dots and arrows](docs/screenshot.png)

- 8 difficulty levels, from 1 to 60 seconds of thinking per move
- Drag or click to move, with legal moves marked on the board
- Premoves, sounds, arrows and circles
- Move list, captured pieces, take back and board flip
- Can also be played in the terminal

This is the web version of [Chess-engine](https://github.com/AbdallahAbdalbasset/Chess-engine).

## Play in the browser

You need a compiler that supports C++17. This has been built and tested on macOS.

```sh
git clone https://github.com/AbdallahAbdalbasset/Chess-Engine-Web.git
cd Chess-Engine-Web
g++ -std=c++17 -O2 -pthread backend/server.cpp Board/Board.cpp Engine/Engine.cpp Board/Pieces/Sources/*.cpp Helper/Helper.cpp -o backend/server
./backend/server
```

Then open <http://localhost:8080>. If that port is taken, choose another one: `./backend/server 8081`. Press Ctrl+C to stop the server. Only your own computer can connect to it.

Choose a difficulty (how long the engine can think per move, from 1 to 60 seconds), then your color.

- **Move:** drag a piece, or click it and then click a marked square.
- **Premove:** choose your next move while the engine is thinking. It's marked in blue and played right after the engine's move if it's legal. Click anywhere on the board to cancel it.
- **Draw:** right-click a square for a circle, or right-drag for an arrow. Hold Shift for red or Alt for blue. Left-click clears them.
- **Look back:** click a move in the list, or use the arrow keys.
- **Other buttons:** take back a move, flip the board (`F`), resign, start a new game, or turn the sound on and off (`M`).

The game is kept if you reload the page. The browser version also ends the game as a draw after threefold repetition, 50 moves without a capture or pawn move, or when only the kings and at most one bishop or knight are left.

## Play in the terminal

```
      a     b     c     d     e     f     g     h

8     BR    BN    BB    BQ    BK    BB    BN    BR    8

7     BP    BP    BP    BP    BP    BP    BP    BP    7

6     --    --    --    --    --    --    --    --    6

5     --    --    --    --    --    --    --    --    5

4     --    --    --    --    WP    --    --    --    4

3     --    --    --    --    --    --    --    --    3

2     WP    WP    WP    WP    --    WP    WP    WP    2

1     WR    WN    WB    WQ    WK    WB    WN    WR    1

      a     b     c     d     e     f     g     h

White played e2e4
Black to move (or help):
```

`W` is white and `B` is black, followed by the piece: `P` pawn, `R` rook, `N` knight, `B` bishop, `Q` queen, `K` king.

### Build and run

From the project folder:

```sh
g++ -std=c++17 -O2 -pthread main.cpp Board/Board.cpp Engine/Engine.cpp Board/Pieces/Sources/*.cpp Helper/Helper.cpp -o chess
./chess
```

Keep `-O2`: the engine has a fixed time per move, so a faster build searches deeper and plays better.

### How to play

When the game starts, it asks two questions:

1. **Difficulty:** how many seconds the engine can think per move, from `1` (easiest) to `60` (hardest). Press Enter for 5.
2. **Side:** white (`w`), black (`b`) or two players (`2`).

Then type your moves:

| Type | What it does |
|---|---|
| `e2e4` | Move the piece on e2 to e4 |
| `e2` | Show where the piece on e2 can go |
| `o-o` | Castle king side (`e1g1` or `e8g8` also works) |
| `o-o-o` | Castle queen side (`e1c1` or `e8c8` also works) |
| `go` | Let the engine play this move for you |
| `help` | List the commands |
| `quit` | Leave the game |

Capital letters, spaces and dashes don't matter, so `E2 - E4` works too. To capture en passant, type the square your pawn lands on, such as `e5d6`.

If a move isn't allowed, the game tells you why and lets you try again:

```
White to move (or help): a1a5
The rook on a1 can't move to a5. Type a1 to see its moves.
```

## Rules

Supported: all piece moves, castling, en passant, promotion, check, checkmate and stalemate.

Not supported yet:

- Promoting to anything other than a queen
- In the terminal: draws by threefold repetition, the 50-move rule, or insufficient material (except when only the two kings are left)

## How the web version works

The page in `frontend/` keeps the list of moves and sends it to the server in `backend/`, which plays them through and answers with the position:

| Request | Answer |
|---|---|
| `/api/state?moves=e2e4,e7e5` | The position after these moves: legal moves, notation, check and result |
| `/api/engine?moves=e2e4&seconds=5` | The same, after the engine has added its move |

The server remembers nothing between requests. Each one runs in its own process, so closing the page or starting a new game stops the engine right away.

## How the engine works

- **Search:** minimax with alpha-beta pruning, split across 4 threads.
- **Time limit:** it searches one move deeper at a time for as long as the difficulty you chose allows, then plays the best move from the last search it completed.
- **Captures and checks:** at the end of each line it keeps following captures, and checks for a few moves, so it doesn't stop in the middle of an exchange.
- **Evaluation:** material, plus a score for where each piece stands. When one side is far ahead, the position of the kings also counts.

## Project structure

| Path | Contents |
|---|---|
| `backend/` | Local web server that connects the page to the engine |
| `frontend/` | The web page: board, pieces and controls |
| `docs/` | Screenshot for this README |
| `main.cpp` | Starts the terminal game |
| `Game.h` | Terminal interface, game loop and sample positions |
| `Board/` | The board, and how each piece moves |
| `Engine/` | Move search and evaluation |
| `Helper/` | Playing and undoing moves, and the check, checkmate and legal move rules |
| `Tests/` | Piece tests (not run by the game) |

## Ideas for later

- Opening book
- Transposition table, to avoid searching the same position twice
- Bitboards, for faster move generation

## Credits

Chess pieces by Colin M.L. Burnett, see `frontend/pieces/LICENSE.txt`. The look of the board is inspired by [Lichess](https://lichess.org); this project is not connected to it.
