const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "please-change-this-secret";
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");
const ALLOWED_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif",
  "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav",
  "audio/aac", "audio/x-m4a", "audio/m4a"
]);

const EXT_BY_MIME = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "audio/webm": ".webm",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/aac": ".aac",
  "audio/x-m4a": ".m4a",
  "audio/m4a": ".m4a"
};

function ensureData() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, "[]");
  if (!fs.existsSync(MESSAGES_FILE)) fs.writeFileSync(MESSAGES_FILE, "[]");
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function publicUser(user) {
  return {
    username: user.username,
    avatar: user.avatar || "",
  };
}

function readToken(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return jwt.verify(token, JWT_SECRET);
}

function sameName(a, b) {
    return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  }
  
  function findUser(username) {
    return readJson(USERS_FILE).find((u) => sameName(u.username, username));
  }

ensureData();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const mime = String(file.mimetype || "").split(";")[0];
    const ext = EXT_BY_MIME[mime] || path.extname(file.originalname || "").toLowerCase() || ".bin";
    cb(null, Date.now() + "-" + Math.random().toString(16).slice(2) + ext);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || "").split(";")[0];
    if (!ALLOWED_TYPES.has(mime)) {
      cb(new Error("只能上传图片或语音"));
      return;
    }
    cb(null, true);
  },
});

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(UPLOAD_DIR));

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
  if (users.some((u) => sameName(u.username, username))) {
    return res.status(409).json({ error: "这个用户名已经被注册了" });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = { username, passwordHash, avatar: "", createdAt: Date.now() };
  users.push(user);
  writeJson(USERS_FILE, users);

  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, ...publicUser(user) });
});

app.post("/api/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const user = findUser(username);

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "用户名或密码不对" });
  }

  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, ...publicUser(user) });
});

app.get("/api/username", (req, res) => {
    const username = String(req.query.name || "").trim();
    if (username.length < 2 || username.length > 20) {
      return res.json({ ok: false, error: "用户名需要 2 到 20 个字" });
    }
    const taken = readJson(USERS_FILE).some((u) => sameName(u.username, username));
    res.json({ ok: !taken, error: taken ? "这个用户名已经被注册了" : "" });
  });

app.get("/api/me", (req, res) => {
  try {
    const payload = readToken(req);
    const user = findUser(payload.username);
    if (!user) return res.status(401).json({ error: "请先登录" });
    res.json(publicUser(user));
  } catch {
    res.status(401).json({ error: "请先登录" });
  }
});

app.get("/api/messages", (req, res) => {
  try {
    readToken(req);
  } catch {
    return res.status(401).json({ error: "请先登录" });
  }
  res.json(readJson(MESSAGES_FILE).slice(-100));
});

app.post("/api/avatar", (req, res) => {
  let payload;
  try {
    payload = readToken(req);
  } catch {
    return res.status(401).json({ error: "请先登录" });
  }

  upload.single("image")(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || "上传失败" });
    if (!req.file) return res.status(400).json({ error: "请选择一张图片" });

    const users = readJson(USERS_FILE);
    const user = users.find((u) => u.username === payload.username);
    if (!user) return res.status(401).json({ error: "请先登录" });

    user.avatar = "/uploads/" + req.file.filename;
    writeJson(USERS_FILE, users);
    io.emit("avatar", publicUser(user));
    res.json(publicUser(user));
  });
});

app.post("/api/upload", (req, res) => {
  try {
    readToken(req);
  } catch {
    return res.status(401).json({ error: "请先登录" });
  }

  upload.single("image")(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || "上传失败" });
    if (!req.file) return res.status(400).json({ error: "请选择要上传的文件" });
    res.json({ url: "/uploads/" + req.file.filename });
  });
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

  socket.on("chat", (payload) => {
    const user = findUser(socket.username);
    if (!user) return;

    let type = "text";
    let content = "";

    if (payload && typeof payload === "object") {
        type = payload.type === "image" || payload.type === "audio" ? payload.type : "text";
      content = String(payload.content || "").trim();
    } else {
      content = String(payload || "").trim();
    }

    if (type === "text") content = content.slice(0, 500);
    if ((type === "image" || type === "audio") && !content.startsWith("/uploads/")) return;
    if (!content) return;

    const message = {
      username: socket.username,
      avatar: user.avatar || "",
      type,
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