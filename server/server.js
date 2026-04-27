const path = require("path");
const express = require("express");
const minesweeperRouter = require("./games/minesweeper");
const battleshipRouter = require("./games/battleship");
const ticTacToeRouter = require("./games/tictactoe");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use("/api/minesweeper", minesweeperRouter);
app.use("/api/battleship", battleshipRouter);
app.use("/api/tictactoe", ticTacToeRouter);
app.use(express.static(path.join(__dirname, "../public")));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

app.listen(PORT, () => {
  console.log(`Game Hub running at http://localhost:${PORT}`);
});
