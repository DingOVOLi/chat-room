const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "please-change-this-secret";
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");

function ensureData() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, "[]");
  if (!fs.existsSync(MESSAGES_FILE)) fs.writeFileSync(MESSAGES_FILE, "[]");
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

ensureData();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.post("/api/register", async (req, res) => {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
  
    if (username.length < 2 || username.length > 20) {
      return res.status(400).json({ error: "用户名需要 2 到 20 个字" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "密码至少 6 位" });
    }
  
    const users = readJson(USERS_FILE);
    if (users.some((u) => u.username === username)) {
      return res.status(409).json({ error: "这个用户名已经被注册了" });
    }
  
    const passwordHash = await bcrypt.hash(password, 10);
    users.push({ username, passwordHash, createdAt: Date.now() });
    writeJson(USERS_FILE, users);
  
    const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, username });
  });
  
  app.post("/api/login", async (req, res) => {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
    const users = readJson(USERS_FILE);
    const user = users.find((u) => u.username === username);
  
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "用户名或密码不对" });
    }
  
    const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, username });
  });
  
  app.get("/api/messages", (req, res) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    try {
      jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({ error: "请先登录" });
    }
    res.json(readJson(MESSAGES_FILE).slice(-100));
  });
  const server = http.createServer(app);
const io = new Server(server);

io.use((socket, next) => {
  try {
    const payload = jwt.verify(socket.handshake.auth.token, JWT_SECRET);
    socket.username = payload.username;
    next();
  } catch {
    next(new Error("未登录"));
  }
});

io.on("connection", (socket) => {
  io.emit("online", { count: io.engine.clientsCount });

  socket.on("chat", (text) => {
    const content = String(text || "").trim().slice(0, 500);
    if (!content) return;

    const message = {
      username: socket.username,
      content,
      time: Date.now(),
    };

    const messages = readJson(MESSAGES_FILE);
    messages.push(message);
    writeJson(MESSAGES_FILE, messages.slice(-500));
    io.emit("chat", message);
  });

  socket.on("disconnect", () => {
    io.emit("online", { count: io.engine.clientsCount });
  });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("聊天室已启动，端口 " + PORT);
  });