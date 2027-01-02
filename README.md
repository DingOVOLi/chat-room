# 纸间

一个可以注册、登录、实时聊天的全栈项目。支持文字、图片、语音消息，也可以改头像和聊天外观。

- 线上地址：https://chat-room-otaq.onrender.com/
- 仓库地址：https://github.com/DingOVOLi/chat-room

## 功能

- 用户注册、登录，用户名不区分大小写且不能重复
- 注册时实时检查用户名是否可用
- JWT 登录态，密码使用 bcrypt 加密存储
- Socket.IO 实时收发消息，显示当前在线人数
- 发送文字、图片、语音
- 头像和背景图可裁剪，手机大图会先在浏览器里压缩再上传
- 可自定义背景图、遮罩透明度、玻璃透明度、气泡样式和消息动画
- 本地开发默认把数据写到 `data/`；配置 `DATABASE_URL` 后改存 PostgreSQL

## 技术栈

| 部分 | 技术 |
| --- | --- |
| 前端 | HTML、CSS、原生 JavaScript |
| 后端 | Node.js、Express |
| 实时通信 | Socket.IO |
| 登录鉴权 | JWT、bcryptjs |
| 文件上传 | Multer |
| 数据库 | PostgreSQL（可选） |
| 部署 | Render |

## 本地运行

需要先安装 [Node.js](https://nodejs.org/)。

```bash
git clone https://github.com/DingOVOLi/chat-room.git
cd chat-room
npm install
npm start
```

浏览器打开 http://localhost:3000

本地不配置数据库时，账号、聊天记录和上传文件会保存在 `data/` 目录。这个目录不会提交到 Git。

## 环境变量

| 变量 | 是否必须 | 说明 |
| --- | --- | --- |
| `PORT` | 否 | 服务端口，默认 `3000`。Render 会自动注入 |
| `JWT_SECRET` | 建议设置 | 签发登录令牌用的密钥。不设置时会使用代码里的默认值 |
| `DATABASE_URL` | 线上建议设置 | PostgreSQL 连接地址。设置后用户、消息、图片和语音都会存进数据库 |

可以参考 `.env.example`。

## 数据存储

Render 免费网站的本地磁盘是临时的。服务休眠、重启或重新部署后，写在磁盘上的文件会丢失。

因此线上如果要长期保存账号和聊天记录，需要：

1. 准备一个 PostgreSQL 数据库
2. 在网站环境变量里填入 `DATABASE_URL`
3. 重新部署

启动时如果检测到 `DATABASE_URL`，程序会自动创建 `users`、`messages`、`files` 三张表。

## 项目结构

```text
chat-room/
  public/          前端页面、样式和交互
  server.js        后端接口、登录鉴权、实时消息、文件上传
  package.json     依赖和启动命令
  .env.example     环境变量示例
```

## 面试时可以讲的点

- 前后端如何通过 HTTP 接口和 WebSocket 配合
- 密码为什么要哈希，登录后为什么用 JWT
- 用户名为什么要做大小写不敏感的唯一校验
- 图片为什么先在前端压缩、裁剪，再上传
- iPhone 录音为什么要优先使用 `audio/mp4`
- 为什么云主机本地磁盘不能当长期存储，以及如何改成数据库
