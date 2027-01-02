const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const { Pool } = require("pg");

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "please-change-this-secret";
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");
const USE_DB = Boolean(process.env.DATABASE_URL);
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

const pool = USE_DB
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes("localhost")
        ? false
        : { rejectUnauthorized: false },
    })
  : null;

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

function fileId() {
  return Date.now() + "-" + Math.random().toString(16).slice(2);
}

function mimeOf(file) {
  return String(file.mimetype || "").split(";")[0];
}

async function initDb() {
  if (!USE_DB) {
    ensureData();
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      username TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      avatar TEXT NOT NULL DEFAULT '',
      created_at BIGINT NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      avatar TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      content TEXT NOT NULL,
      time BIGINT NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      data BYTEA NOT NULL,
      created_at BIGINT NOT NULL
    )
  `);
}

async function getUsers() {
  if (!USE_DB) return readJson(USERS_FILE);
  const result = await pool.query(
    "SELECT username, password_hash AS \"passwordHash\", avatar, created_at AS \"createdAt\" FROM users"
  );
  return result.rows;
}

async function findUser(username) {
  const users = await getUsers();
  return users.find((u) => sameName(u.username, username));
}

async function saveUser(user) {
  if (!USE_DB) {
    const users = readJson(USERS_FILE);
    users.push(user);
    writeJson(USERS_FILE, users);
    return;
  }
  await pool.query(
    "INSERT INTO users (username, password_hash, avatar, created_at) VALUES ($1, $2, $3, $4)",
    [user.username, user.passwordHash, user.avatar || "", user.createdAt]
  );
}

async function updateAvatar(username, avatar) {
  if (!USE_DB) {
    const users = readJson(USERS_FILE);
    const user = users.find((u) => sameName(u.username, username));
    if (!user) return null;
    user.avatar = avatar;
    writeJson(USERS_FILE, users);
    return user;
  }
  const result = await pool.query(
    "UPDATE users SET avatar = $1 WHERE LOWER(username) = LOWER($2) RETURNING username, password_hash AS \"passwordHash\", avatar, created_at AS \"createdAt\"",
    [avatar, username]
  );
  return result.rows[0] || null;
}

async function getMessages() {
  if (!USE_DB) return readJson(MESSAGES_FILE).slice(-100);
  const result = await pool.query(
    "SELECT username, avatar, type, content, time FROM messages ORDER BY id DESC LIMIT 100"
  );
  return result.rows.reverse();
}

async function saveMessage(message) {
  if (!USE_DB) {
    const messages = readJson(MESSAGES_FILE);
    messages.push(message);
    writeJson(MESSAGES_FILE, messages.slice(-500));
    return;
  }
  await pool.query(
    "INSERT INTO messages (username, avatar, type, content, time) VALUES ($1, $2, $3, $4, $5)",
    [message.username, message.avatar || "", message.type, message.content, message.time]
  );
  await pool.query(`
    DELETE FROM messages
    WHERE id NOT IN (SELECT id FROM messages ORDER BY id DESC LIMIT 500)
  `);
}

async function saveUpload(file) {
  const mime = mimeOf(file);
  const ext = EXT_BY_MIME[mime] || path.extname(file.originalname || "").toLowerCase() || ".bin";
  const id = fileId() + ext;

  if (!USE_DB) {
    ensureData();
    fs.writeFileSync(path.join(UPLOAD_DIR, id), file.buffer);
    return "/uploads/" + id;
  }

  await pool.query(
    "INSERT INTO files (id, mime, data, created_at) VALUES ($1, $2, $3, $4)",
    [id, mime || "application/octet-stream", file.buffer, Date.now()]
  );
  return "/uploads/" + id;
}

async function readUpload(id) {
  if (!USE_DB) {
    const filePath = path.join(UPLOAD_DIR, id);
    if (!fs.existsSync(filePath)) return null;
    return {
      mime: "application/octet-stream",
      data: fs.readFileSync(filePath),
    };
  }
  const result = await pool.query("SELECT mime, data FROM files WHERE id = $1", [id]);
  return result.rows[0] || null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_TYPES.has(mimeOf(file))) {
      cb(new Error("只能上传图片或语音"));
      return;
    }
    cb(null, true);
  },
});

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/uploads/:id", async (req, res) => {
  try {
    const file = await readUpload(req.params.id);
    if (!file) return res.status(404).end();
    res.setHeader("Content-Type", file.mime || "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=31536000");
    res.send(file.data);
  } catch {
    res.status(500).end();
  }
});

app.post("/api/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  if (username.length < 2 || username.length > 20) {
    return res.status(400).json({ error: "用户名需要 2 到 20 个字" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "密码至少 6 位" });
  }

  if (await findUser(username)) {
    return res.status(409).json({ error: "这个用户名已经被注册了" });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = { username, passwordHash, avatar: "", createdAt: Date.now() };
  await saveUser(user);

  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, ...publicUser(user) });
});

app.post("/api/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const user = await findUser(username);

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "用户名或密码不对" });
  }

  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, ...publicUser(user) });
});

app.get("/api/username", async (req, res) => {
  const username = String(req.query.name || "").trim();
  if (username.length < 2 || username.length > 20) {
    return res.json({ ok: false, error: "用户名需要 2 到 20 个字" });
  }
  const taken = Boolean(await findUser(username));
  res.json({ ok: !taken, error: taken ? "这个用户名已经被注册了" : "" });
});

app.get("/api/me", async (req, res) => {
  try {
    const payload = readToken(req);
    const user = await findUser(payload.username);
    if (!user) return res.status(401).json({ error: "请先登录" });
    res.json(publicUser(user));
  } catch {
    res.status(401).json({ error: "请先登录" });
  }
});

app.get("/api/messages", async (req, res) => {
  try {
    readToken(req);
  } catch {
    return res.status(401).json({ error: "请先登录" });
  }
  res.json(await getMessages());
});

app.post("/api/avatar", (req, res) => {
  let payload;
  try {
    payload = readToken(req);
  } catch {
    return res.status(401).json({ error: "请先登录" });
  }

  upload.single("image")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "上传失败" });
    if (!req.file) return res.status(400).json({ error: "请选择一张图片" });

    try {
      const avatar = await saveUpload(req.file);
      const user = await updateAvatar(payload.username, avatar);
      if (!user) return res.status(401).json({ error: "请先登录" });
      io.emit("avatar", publicUser(user));
      res.json(publicUser(user));
    } catch {
      res.status(500).json({ error: "头像保存失败" });
    }
  });
});

app.post("/api/upload", (req, res) => {
  try {
    readToken(req);
  } catch {
    return res.status(401).json({ error: "请先登录" });
  }

  upload.single("image")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "上传失败" });
    if (!req.file) return res.status(400).json({ error: "请选择要上传的文件" });
    try {
      const url = await saveUpload(req.file);
      res.json({ url });
    } catch {
      res.status(500).json({ error: "文件保存失败" });
    }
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

  socket.on("chat", async (payload) => {
    const user = await findUser(socket.username);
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
      username: user.username,
      avatar: user.avatar || "",
      type,
      content,
      time: Date.now(),
    };

    await saveMessage(message);
    io.emit("chat", message);
  });

  socket.on("disconnect", () => {
    io.emit("online", { count: io.engine.clientsCount });
  });
});

initDb()
  .then(() => {
    server.listen(PORT, "0.0.0.0", () => {
      console.log("聊天室已启动，端口 " + PORT + (USE_DB ? "，已连接数据库" : "，使用本地文件"));
    });
  })
  .catch((err) => {
    console.error("数据库初始化失败", err);
    process.exit(1);
  });
