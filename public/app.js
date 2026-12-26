const authPage = document.getElementById("authPage");
const chatPage = document.getElementById("chatPage");
const authMsg = document.getElementById("authMsg");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const list = document.getElementById("list");
const textInput = document.getElementById("text");

let token = localStorage.getItem("token") || "";
let me = localStorage.getItem("username") || "";
let socket = null;

function showAuth(message) {
  chatPage.classList.add("hidden");
  authPage.classList.remove("hidden");
  authMsg.textContent = message || "";
}

function showChat(username) {
  authPage.classList.add("hidden");
  chatPage.classList.remove("hidden");
  document.getElementById("me").textContent = username;
}

function addMessage(message) {
  const item = document.createElement("div");
  item.className = "item" + (message.username === me ? " me" : "");
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = message.username;
  const content = document.createElement("span");
  content.textContent = message.content;
  item.appendChild(name);
  item.appendChild(content);
  list.appendChild(item);
  list.scrollTop = list.scrollHeight;
}

async function api(url, body) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: token ? "Bearer " + token : "",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "请求失败");
  return data;
}

async function enterChat(username, newToken) {
  me = username;
  token = newToken;
  localStorage.setItem("username", me);
  localStorage.setItem("token", token);
  showChat(me);
  list.innerHTML = "";

  const history = await api("/api/messages");
  history.forEach(addMessage);

  if (socket) socket.disconnect();
  socket = io({ auth: { token } });
  socket.on("chat", addMessage);
  socket.on("online", (info) => {
    document.getElementById("online").textContent = "在线 " + info.count + " 人";
  });
}

document.getElementById("registerBtn").onclick = async () => {
  try {
    const data = await api("/api/register", {
      username: usernameInput.value,
      password: passwordInput.value,
    });
    await enterChat(data.username, data.token);
  } catch (err) {
    showAuth(err.message);
  }
};

document.getElementById("loginBtn").onclick = async () => {
  try {
    const data = await api("/api/login", {
      username: usernameInput.value,
      password: passwordInput.value,
    });
    await enterChat(data.username, data.token);
  } catch (err) {
    showAuth(err.message);
  }
};

document.getElementById("logoutBtn").onclick = () => {
  localStorage.removeItem("token");
  localStorage.removeItem("username");
  token = "";
  me = "";
  if (socket) socket.disconnect();
  showAuth("");
};

document.getElementById("chatForm").onsubmit = (event) => {
  event.preventDefault();
  const text = textInput.value.trim();
  if (!text || !socket) return;
  socket.emit("chat", text);
  textInput.value = "";
};

if (token && me) {
  enterChat(me, token).catch(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    showAuth("登录已过期，请重新登录");
  });
} else {
  showAuth("");
}