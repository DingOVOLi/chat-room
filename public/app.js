const authPage = document.getElementById("authPage");
const chatPage = document.getElementById("chatPage");
const authMsg = document.getElementById("authMsg");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const list = document.getElementById("list");
const textInput = document.getElementById("text");
const myAvatar = document.getElementById("myAvatar");
const dropHint = document.getElementById("dropHint");
const lightbox = document.getElementById("lightbox");
const lightboxImg = document.getElementById("lightboxImg");
const settingsPanel = document.getElementById("settingsPanel");
const bgLayer = document.getElementById("bgLayer");
const dimRange = document.getElementById("dimRange");
const glassRange = document.getElementById("glassRange");
const bubbleSelect = document.getElementById("bubbleSelect");
const animSelect = document.getElementById("animSelect");

let token = localStorage.getItem("token") || "";
let me = localStorage.getItem("username") || "";
let myAvatarUrl = localStorage.getItem("avatar") || "";
let socket = null;

const appearance = {
  bgImage: localStorage.getItem("bgImage") || "",
  dim: localStorage.getItem("dim") || "42",
  glass: localStorage.getItem("glass") || "14",
  bubble: localStorage.getItem("bubble") || "glass",
  anim: localStorage.getItem("anim") || "rise",
};

function showAuth(message) {
  chatPage.classList.add("hidden");
  authPage.classList.remove("hidden");
  authMsg.textContent = message || "";
}

function paintAvatar(el, username, avatar) {
  el.innerHTML = "";
  if (avatar) {
    const img = document.createElement("img");
    img.src = avatar;
    img.alt = username + " 的头像";
    el.appendChild(img);
  } else {
    el.textContent = (username || "?").slice(0, 1);
  }
}

function showChat(username) {
  authPage.classList.add("hidden");
  chatPage.classList.remove("hidden");
  document.getElementById("me").textContent = username;
  paintAvatar(myAvatar, username, myAvatarUrl);
}

function formatTime(time) {
  return new Date(time).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function applyAppearance() {
  document.documentElement.style.setProperty("--dim", String(Number(appearance.dim) / 100));
  document.documentElement.style.setProperty("--glass", String(Number(appearance.glass) / 100));
  document.body.dataset.bubble = appearance.bubble;
  document.body.dataset.anim = appearance.anim;
  bgLayer.style.backgroundImage = appearance.bgImage
    ? `url("${appearance.bgImage}")`
    : "";
  dimRange.value = appearance.dim;
  glassRange.value = appearance.glass;
  bubbleSelect.value = appearance.bubble;
  animSelect.value = appearance.anim;
}

function saveAppearance() {
  localStorage.setItem("dim", appearance.dim);
  localStorage.setItem("glass", appearance.glass);
  localStorage.setItem("bubble", appearance.bubble);
  localStorage.setItem("anim", appearance.anim);
  if (appearance.bgImage) localStorage.setItem("bgImage", appearance.bgImage);
  else localStorage.removeItem("bgImage");
  applyAppearance();
}

function addMessage(message) {
  const mine = message.username === me;
  const row = document.createElement("article");
  row.className = "row-msg" + (mine ? " me" : "");
  row.dataset.username = message.username;

  const avatar = document.createElement("div");
  avatar.className = "bubble-avatar";
  paintAvatar(avatar, message.username, message.avatar || (mine ? myAvatarUrl : ""));

  const slip = document.createElement("div");
  slip.className = "slip";

  const meta = document.createElement("div");
  meta.className = "meta";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = message.username;
  const time = document.createElement("time");
  time.textContent = formatTime(message.time || Date.now());
  meta.appendChild(name);
  meta.appendChild(time);

  const body = document.createElement("div");
  body.className = "body";
  if (message.type === "image") {
    const img = document.createElement("img");
    img.src = message.content;
    img.alt = message.username + " 发送的图片";
    img.onclick = () => {
      lightboxImg.src = message.content;
      lightbox.classList.remove("hidden");
    };
    body.appendChild(img);
  } else if (message.type === "audio") {
    const wrap = document.createElement("div");
    wrap.className = "voice";
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = message.content;
    wrap.appendChild(audio);
    body.appendChild(wrap);
  } else {
    body.textContent = message.content;
  }

  slip.appendChild(meta);
  slip.appendChild(body);
  row.appendChild(avatar);
  row.appendChild(slip);
  list.appendChild(row);
  list.scrollTop = list.scrollHeight;
}

function refreshAvatars(username, avatar) {
  if (username === me) {
    myAvatarUrl = avatar || "";
    localStorage.setItem("avatar", myAvatarUrl);
    paintAvatar(myAvatar, me, myAvatarUrl);
  }
  document.querySelectorAll(".row-msg").forEach((row) => {
    if (row.dataset.username === username) {
      paintAvatar(row.querySelector(".bubble-avatar"), username, avatar);
    }
  });
}

async function api(url, options = {}) {
  const headers = Object.assign(
    { Authorization: token ? "Bearer " + token : "" },
    options.headers || {}
  );
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }
  const res = await fetch(url, Object.assign({}, options, { headers }));
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "请求失败");
  return data;
}

async function uploadImage(file) {
  const form = new FormData();
  form.append("image", file);
  return api("/api/upload", { method: "POST", body: form });
}

async function sendImage(file) {
  if (!file || !socket) return;
  const data = await uploadImage(file);
  socket.emit("chat", { type: "image", content: data.url });
}

async function enterChat(username, newToken, avatar) {
  me = username;
  token = newToken;
  myAvatarUrl = avatar || "";
  localStorage.setItem("username", me);
  localStorage.setItem("token", token);
  localStorage.setItem("avatar", myAvatarUrl);
  showChat(me);
  list.innerHTML = "";

  const history = await api("/api/messages");
  history.forEach(addMessage);

  if (socket) socket.disconnect();
  socket = io({ auth: { token } });
  socket.on("chat", addMessage);
  socket.on("avatar", (user) => refreshAvatars(user.username, user.avatar));
  socket.on("online", (info) => {
    document.getElementById("online").textContent = "在线 " + info.count + " 人";
  });
}


const nameHint = document.getElementById("nameHint");
const voiceBtn = document.getElementById("voiceBtn");
let nameTimer = null;
let recorder = null;
let chunks = [];
let recording = false;

usernameInput.oninput = () => {
  clearTimeout(nameTimer);
  nameTimer = setTimeout(async () => {
    const name = usernameInput.value.trim();
    if (!name) {
      nameHint.textContent = "";
      nameHint.className = "hint";
      return;
    }
    try {
      const res = await fetch("/api/username?name=" + encodeURIComponent(name));
      const data = await res.json();
      nameHint.textContent = data.ok ? "这个名字可以用" : data.error;
      nameHint.className = "hint " + (data.ok ? "ok" : "bad");
    } catch {
      nameHint.textContent = "";
      nameHint.className = "hint";
    }
  }, 250);
};

async function uploadBlob(blob, filename) {
  const form = new FormData();
  form.append("image", blob, filename);
  return api("/api/upload", { method: "POST", body: form });
}

async function startRecord() {
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    alert("这个浏览器不支持录音");
    return;
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.onstop = async () => {
    stream.getTracks().forEach((track) => track.stop());
    voiceBtn.classList.remove("recording");
    recording = false;
    if (!chunks.length || !socket) return;
    try {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 2000) {
          alert("录音太短或没有收到声音，请重新录 2 秒以上");
          return;
        }
        const data = await uploadBlob(blob, "voice.webm");
      socket.emit("chat", { type: "audio", content: data.url });
    } catch (err) {
      alert(err.message);
    }
  };
  recorder.start(200);
  recording = true;
  voiceBtn.classList.add("recording");
  voiceBtn.title = "正在录音，再点一次结束";
}

function stopRecord() {
    if (recorder && recording) {
      if (recorder.state === "recording") recorder.requestData();
      recorder.stop();
    }
  }

voiceBtn.onclick = async () => {
  try {
    if (recording) stopRecord();
    else await startRecord();
  } catch (err) {
    alert("无法使用麦克风，请允许浏览器录音");
  }
};

document.getElementById("authForm").onsubmit = (event) => {
  event.preventDefault();
  document.getElementById("loginBtn").click();
};

document.getElementById("registerBtn").onclick = async () => {
  try {
    const check = await fetch("/api/username?name=" + encodeURIComponent(usernameInput.value.trim()));
    const result = await check.json();
    if (!result.ok) throw new Error(result.error || "这个用户名已经被注册了");
    const data = await api("/api/register", {
      method: "POST",
      body: {
        username: usernameInput.value,
        password: passwordInput.value,
      },
    });
    await enterChat(data.username, data.token, data.avatar);
  } catch (err) {
    showAuth(err.message);
  }
};

document.getElementById("loginBtn").onclick = async () => {
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: {
        username: usernameInput.value,
        password: passwordInput.value,
      },
    });
    await enterChat(data.username, data.token, data.avatar);
  } catch (err) {
    showAuth(err.message);
  }
};

document.getElementById("logoutBtn").onclick = () => {
  localStorage.removeItem("token");
  localStorage.removeItem("username");
  localStorage.removeItem("avatar");
  token = "";
  me = "";
  myAvatarUrl = "";
  if (socket) socket.disconnect();
  showAuth("");
};

document.getElementById("chatForm").onsubmit = (event) => {
  event.preventDefault();
  const text = textInput.value.trim();
  if (!text || !socket) return;
  socket.emit("chat", { type: "text", content: text });
  textInput.value = "";
};

document.getElementById("avatarBtn").onclick = () => {
  document.getElementById("avatarInput").click();
};

document.getElementById("attachBtn").onclick = () => {
  document.getElementById("imageInput").click();
};

document.getElementById("avatarInput").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const form = new FormData();
    form.append("image", file);
    const data = await api("/api/avatar", { method: "POST", body: form });
    refreshAvatars(data.username, data.avatar);
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("imageInput").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  try {
    await sendImage(file);
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("settingsBtn").onclick = () => {
  settingsPanel.classList.remove("hidden");
};

document.getElementById("closeSettingsBtn").onclick = () => {
  settingsPanel.classList.add("hidden");
};

settingsPanel.onclick = (event) => {
  if (event.target === settingsPanel) settingsPanel.classList.add("hidden");
};

document.getElementById("bgInput").onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 1.5 * 1024 * 1024) {
    alert("背景图请小于 1.5MB");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    appearance.bgImage = String(reader.result || "");
    saveAppearance();
  };
  reader.readAsDataURL(file);
};

document.getElementById("clearBgBtn").onclick = () => {
  appearance.bgImage = "";
  saveAppearance();
};

dimRange.oninput = () => {
  appearance.dim = dimRange.value;
  saveAppearance();
};

glassRange.oninput = () => {
  appearance.glass = glassRange.value;
  saveAppearance();
};

bubbleSelect.onchange = () => {
  appearance.bubble = bubbleSelect.value;
  saveAppearance();
};

animSelect.onchange = () => {
  appearance.anim = animSelect.value;
  saveAppearance();
};

["dragenter", "dragover"].forEach((name) => {
  chatPage.addEventListener(name, (event) => {
    event.preventDefault();
    if (!chatPage.classList.contains("hidden")) dropHint.classList.remove("hidden");
  });
});

["dragleave", "drop"].forEach((name) => {
  chatPage.addEventListener(name, (event) => {
    event.preventDefault();
    if (name === "dragleave" && event.target !== chatPage) return;
    dropHint.classList.add("hidden");
  });
});

chatPage.addEventListener("drop", async (event) => {
  const file = event.dataTransfer.files[0];
  dropHint.classList.add("hidden");
  try {
    await sendImage(file);
  } catch (err) {
    alert(err.message);
  }
});

lightbox.onclick = () => lightbox.classList.add("hidden");

applyAppearance();

if (token && me) {
  api("/api/me")
    .then((user) => enterChat(user.username, token, user.avatar))
    .catch(() => {
      localStorage.removeItem("token");
      localStorage.removeItem("username");
      localStorage.removeItem("avatar");
      showAuth("登录已过期，请重新登录");
    });
} else {
  showAuth("");
}