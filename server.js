const express = require("express");
const crypto = require("crypto");
const QRCode = require("qrcode");
const helmet = require("helmet");
const compression = require("compression");
const path = require("path");
const fs = require("fs");

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.sendStatus(200);
    next();
});

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "LEX_ADMIN_123";
const APK_FILE_PATH = path.join(__dirname, "rivex_tool.apk");
const RELEASE_DURATION_MS = 30 * 60 * 1000; // ৩০ মিনিট

const releases = new Map();

function formatRemaining(ms) {
    if (ms <= 0) return "Expired";
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}m ${sec}s left`;
}

async function buildReleaseList(baseUrl) {
    const now = Date.now();
    const items = [];

    for (const [token, item] of releases.entries()) {
        const rem = item.expiresAt - now;
        const expired = rem <= 0;
        if (expired && item.approved) {
            item.approved = false;
        }
        const downloadUrl = `${baseUrl}/d/${token}`;
        const qrDataUrl = await QRCode.toDataURL(downloadUrl, { width: 180, margin: 1 });

        items.push({
            token,
            expired,
            approved: item.approved,
            remainingMs: Math.max(0, rem),
            remainingText: formatRemaining(rem),
            downloadUrl,
            qrDataUrl
        });
    }

    return items.reverse();
}

app.get("/", async (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) {
        return res.send(`
            <!DOCTYPE html>
            <html>
            <head>
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>RIVEX Render Dashboard Login</title>
                <style>
                    body { font-family: Arial, sans-serif; background: #0b0f17; color: #fff; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
                    .box { background: #151b26; padding: 24px; border-radius: 12px; width: 90%; max-width: 360px; border: 1px solid #263248; }
                    input, button { width: 100%; padding: 12px; margin-top: 10px; border-radius: 8px; border: none; box-sizing: border-box; }
                    input { background: #0c1018; color: #fff; }
                    button { background: #238636; color: #fff; font-weight: bold; cursor: pointer; }
                </style>
            </head>
            <body>
                <form class="box" method="GET" action="/">
                    <h3>RIVEX TOOL • RENDER DASHBOARD</h3>
                    <input type="password" name="key" placeholder="Enter Admin Key" required />
                    <button type="submit">OPEN DASHBOARD</button>
                </form>
            </body>
            </html>
        `);
    }

    const baseUrl = `${req.protocol}://${req.get("host")}`;
    const items = await buildReleaseList(baseUrl);

    const rowsHtml = items.map(it => `
        <div class="card">
            <div class="top">
                <div>
                    <div><b>Token:</b> <code>${it.token}</code></div>
                    <div><b>Timer:</b> ${it.expired ? '<span class="bad">EXPIRED (30m over)</span>' : `<span class="good">ACTIVE (${it.remainingText})</span>`}</div>
                    <div><b>Permission:</b> ${it.approved ? '<span class="good">APPROVED</span>' : '<span class="bad">LOCKED (Permission Needed)</span>'}</div>
                    <div class="url"><b>URL:</b> <a href="${it.downloadUrl}" target="_blank" style="color:#58a6ff;">${it.downloadUrl}</a></div>
                </div>
                <img src="${it.qrDataUrl}" alt="QR Code" />
            </div>
            <div class="actions">
                <form method="POST" action="/approve/${it.token}?key=${encodeURIComponent(key)}" style="display:inline;">
                    <button class="btn-green" type="submit">APPROVE + RENEW 30M</button>
                </form>
                <form method="POST" action="/revoke/${it.token}?key=${encodeURIComponent(key)}" style="display:inline;">
                    <button class="btn-red" type="submit">REVOKE PERMISSION</button>
                </form>
            </div>
        </div>
    `).join("");

    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>RIVEX Release Control • Render</title>
            <style>
                body { font-family: Arial, sans-serif; background: #0b0f17; color: #f0f6fc; margin: 0; padding: 18px; }
                .header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; background: #151b26; padding: 16px; border-radius: 12px; margin-bottom: 18px; border: 1px solid #263248; }
                .release-btn { background: #1f6feb; color: #fff; border: none; padding: 12px 18px; border-radius: 8px; font-weight: bold; cursor: pointer; }
                .card { background: #151b26; padding: 16px; border-radius: 12px; margin-bottom: 14px; border: 1px solid #263248; }
                .top { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; align-items: center; }
                .url { margin-top: 8px; word-break: break-all; font-size: 13px; }
                .good { color: #3fb950; font-weight: bold; }
                .bad { color: #f85149; font-weight: bold; }
                .actions { margin-top: 12px; display: flex; gap: 10px; flex-wrap: wrap; }
                button { border: none; padding: 9px 14px; border-radius: 8px; font-weight: bold; cursor: pointer; }
                .btn-green { background: #238636; color: #fff; }
                .btn-red { background: #da3633; color: #fff; }
                img { border-radius: 8px; background: #fff; padding: 4px; }
            </style>
        </head>
        <body>
            <div class="header">
                <div>
                    <h2 style="margin:0;">RIVEX TOOL • 30-MIN RELEASE & QR</h2>
                    <small style="color:#8b949e;">Expires after 30 minutes • Requires your permission after expiry</small>
                </div>
                <form method="POST" action="/release?key=${encodeURIComponent(key)}">
                    <button class="release-btn" type="submit">+ RELEASE NEW LINK (30 MIN)</button>
                </form>
            </div>
            ${rowsHtml || '<div class="card">No active release links yet. Click <b>+ RELEASE NEW LINK (30 MIN)</b> to generate a URL & QR code.</div>'}
        </body>
        </html>
    `);
});

app.post("/release", (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).send("Unauthorized");

    const token = crypto.randomBytes(6).toString("hex");
    releases.set(token, {
        createdAt: Date.now(),
        expiresAt: Date.now() + RELEASE_DURATION_MS,
        approved: true
    });

    res.redirect(`/?key=${encodeURIComponent(key)}`);
});

app.post("/approve/:token", (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).send("Unauthorized");

    const item = releases.get(req.params.token);
    if (!item) return res.status(404).send("Token not found");

    item.approved = true;
    item.expiresAt = Date.now() + RELEASE_DURATION_MS;
    res.redirect(`/?key=${encodeURIComponent(key)}`);
});

app.post("/revoke/:token", (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).send("Unauthorized");

    const item = releases.get(req.params.token);
    if (!item) return res.status(404).send("Token not found");

    item.approved = false;
    res.redirect(`/?key=${encodeURIComponent(key)}`);
});

app.get("/api/releases", async (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).json({ error: "Unauthorized" });

    const baseUrl = `${req.protocol}://${req.get("host")}`;
    const items = await buildReleaseList(baseUrl);
    res.json({ items });
});

app.post("/api/release", (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).json({ error: "Unauthorized" });

    const token = crypto.randomBytes(6).toString("hex");
    releases.set(token, {
        createdAt: Date.now(),
        expiresAt: Date.now() + RELEASE_DURATION_MS,
        approved: true
    });
    res.json({ ok: true, token });
});

app.post("/api/approve/:token", (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).json({ error: "Unauthorized" });

    const item = releases.get(req.params.token);
    if (!item) return res.status(404).json({ error: "Not found" });

    item.approved = true;
    item.expiresAt = Date.now() + RELEASE_DURATION_MS;
    res.json({ ok: true });
});

app.post("/api/revoke/:token", (req, res) => {
    const key = req.query.key || "";
    if (key !== ADMIN_KEY) return res.status(401).json({ error: "Unauthorized" });

    const item = releases.get(req.params.token);
    if (!item) return res.status(404).json({ error: "Not found" });

    item.approved = false;
    res.json({ ok: true });
});

app.get("/d/:token", (req, res) => {
    const item = releases.get(req.params.token);
    if (!item) {
        return res.status(404).send("<h2>Invalid Release Link</h2><p>Permission required from owner.</p>");
    }

    const now = Date.now();
    if (now > item.expiresAt) {
        item.approved = false;
        return res.status(410).send("<h2>Link Expired (30 Minutes Over)</h2><p>Download time ended. Please take permission from owner again.</p>");
    }

    if (!item.approved) {
        return res.status(403).send("<h2>Permission Required</h2><p>This release is locked. Ask owner to approve permission.</p>");
    }

    if (fs.existsSync(APK_FILE_PATH)) {
        return res.download(APK_FILE_PATH, "RIVEX_TOOL.apk");
    }

    return res.send(`
        <h2>RIVEX TOOL Release Verified (Within 30 Minutes)</h2>
        <p>Time remaining: <b>${formatRemaining(item.expiresAt - now)}</b></p>
        <p>Place your <code>rivex_tool.apk</code> file in the server folder to serve direct APK download.</p>
    `);
});

app.listen(PORT, () => {
    console.log(`RIVEX Render server running on port ${PORT}`);
});
