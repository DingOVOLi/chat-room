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
const cropper = document.getElementById("cropper");
const cropStage = document.getElementById("cropStage");
const cropImage = document.getElementById("cropImage");
const cropBox = document.getElementById("cropBox");
const cropZoom = document.getElementById("cropZoom");
const cropTitle = document.getElementById("cropTitle");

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

const cropState = {
  mode: "avatar",
  scale: 1,
  x: 0,
  y: 0,
  dragging: false,
  lastX: 0,
  lastY: 0,
  resolve: null,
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
    audio.preload = "metadata";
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
  let data = {};
  try {
    data = await res.json();
  } catch {
    throw new Error("服务器没有返回有效结果");
  }
  if (!res.ok) throw new Error(data.error || "请求失败");
  return data;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("这张图片手机读不出来，请换一张 jpg 或 png"));
      img.src = String(reader.result || "");
    };
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

async function compressImage(file, maxSide) {
  const img = await loadImage(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await canvasToBlob(canvas, 0.86);
  if (!blob) throw new Error("图片处理失败");
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

function applyCropTransform() {
  cropImage.style.transform =
    "translate(-50%, -50%) translate(" + cropState.x + "px, " + cropState.y + "px) scale(" + cropState.scale + ")";
}

function openCropper(file, mode) {
  return new Promise(async (resolve, reject) => {
    try {
      const img = await loadImage(file);
      cropState.mode = mode;
      cropState.scale = 1;
      cropState.x = 0;
      cropState.y = 0;
      cropState.resolve = resolve;
      cropZoom.value = "1";
      cropTitle.textContent = mode === "avatar" ? "裁剪头像" : "裁剪背景";
      cropBox.className = "crop-box " + (mode === "avatar" ? "square" : "wide");
      cropImage.onload = () => {
        const stage = cropStage.getBoundingClientRect();
        const fit = Math.max(stage.width / cropImage.naturalWidth, stage.height / cropImage.naturalHeight);
        cropImage.style.width = cropImage.naturalWidth * fit + "px";
        cropImage.style.height = cropImage.naturalHeight * fit + "px";
        applyCropTransform();
      };
      cropImage.src = img.src;
      cropper.classList.remove("hidden");
    } catch (err) {
      reject(err);
    }
  });
}

function closeCropper(result) {
  cropper.classList.add("hidden");
  cropImage.removeAttribute("src");
  if (cropState.resolve) cropState.resolve(result || null);
  cropState.resolve = null;
}

async function exportCrop() {
  const stageRect = cropStage.getBoundingClientRect();
  const boxRect = cropBox.getBoundingClientRect();
  const imgRect = cropImage.getBoundingClientRect();
  const scaleX = cropImage.naturalWidth / imgRect.width;
  const scaleY = cropImage.naturalHeight / imgRect.height;
  const sx = Math.max(0, (boxRect.left - imgRect.left) * scaleX);
  const sy = Math.max(0, (boxRect.top - imgRect.top) * scaleY);
  const sw = Math.min(cropImage.naturalWidth - sx, boxRect.width * scaleX);
  const sh = Math.min(cropImage.naturalHeight - sy, boxRect.height * scaleY);
  const canvas = document.createElement("canvas");
  const maxSide = cropState.mode === "avatar" ? 512 : 1280;
  const outScale = Math.min(1, maxSide / Math.max(sw, sh));
  canvas.width = Math.max(1, Math.round(sw * outScale));
  canvas.height = Math.max(1, Math.round(sh * outScale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(cropImage, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  const blob = await canvasToBlob(canvas, 0.88);
  if (!blob) throw new Error("裁剪失败");
  return blob;
}

async function uploadImage(file) {
  const form = new FormData();
  form.append("image", file);
  return api("/api/upload", { method: "POST", body: form });
}

async function sendImage(file) {
  if (!file || !socket) return;
  const compressed = await compressImage(file, 1600);
  const data = await uploadImage(compressed);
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
  const mimeType = MediaRecorder.isTypeSupported("audio/mp4")
    ? "audio/mp4"
    : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "";
  recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.onstop = async () => {
    stream.getTracks().forEach((track) => track.stop());
    voiceBtn.classList.remove("recording");
    recording = false;
    voiceBtn.title = "录音";
    if (!chunks.length || !socket) return;
    try {
      const mime = recorder.mimeType || "audio/webm";
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 2000) {
        alert("录音太短或没有收到声音，请重新录 2 秒以上");
        return;
      }
      const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
      const data = await uploadBlob(blob, "voice." + ext);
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
    const blob = await openCropper(file, "avatar");
    if (!blob) return;
    const form = new FormData();
    form.append("image", blob, "avatar.jpg");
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

document.getElementById("bgInput").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    settingsPanel.classList.add("hidden");
    const blob = await openCropper(file, "background");
    if (!blob) {
      settingsPanel.classList.remove("hidden");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      appearance.bgImage = String(reader.result || "");
      saveAppearance();
    };
    reader.readAsDataURL(blob);
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("clearBgBtn").onclick = () => {
  appearance.bgImage = "";
  saveAppearance();
};

cropStage.addEventListener("pointerdown", (event) => {
  cropState.dragging = true;
  cropState.lastX = event.clientX;
  cropState.lastY = event.clientY;
  cropStage.setPointerCapture(event.pointerId);
});

cropStage.addEventListener("pointermove", (event) => {
  if (!cropState.dragging) return;
  cropState.x += event.clientX - cropState.lastX;
  cropState.y += event.clientY - cropState.lastY;
  cropState.lastX = event.clientX;
  cropState.lastY = event.clientY;
  applyCropTransform();
});

cropStage.addEventListener("pointerup", () => {
  cropState.dragging = false;
});

cropZoom.oninput = () => {
  cropState.scale = Number(cropZoom.value);
  applyCropTransform();
};

document.getElementById("cropCancel").onclick = () => closeCropper(null);

document.getElementById("cropOk").onclick = async () => {
  try {
    const blob = await exportCrop();
    closeCropper(blob);
  } catch (err) {
    alert(err.message);
  }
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
