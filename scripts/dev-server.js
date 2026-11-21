const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

function parseEnvValue(raw) {
  const value = raw.trim();
  if (value.length >= 2 && value[0] === value[value.length - 1] && (value[0] === '"' || value[0] === "'")) {
    const inner = value.slice(1, -1);
    return value[0] === '"'
      ? inner.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner;
  }
  return value.replace(/\s+#.*$/, "").trim();
}

function loadLocalEnv() {
  const envFile = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envFile)) {
    throw new Error("Missing .env. Copy .env.example to .env and configure the local values.");
  }

  const lines = fs.readFileSync(envFile, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) throw new Error(`Invalid .env syntax on line ${index + 1}`);
    if (process.env[match[1]] === undefined) process.env[match[1]] = parseEnvValue(match[2]);
  });
}

function sendError(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: message }));
}

async function main() {
  loadLocalEnv();

  const publicDir = path.join(process.cwd(), "public");
  const staticFiles = new Map([
    ["/", { body: fs.readFileSync(path.join(publicDir, "index.html")), type: "text/html; charset=utf-8" }],
    ["/mobile.html", { body: fs.readFileSync(path.join(publicDir, "mobile.html")), type: "text/html; charset=utf-8" }],
    ["/app.js", { body: fs.readFileSync(path.join(publicDir, "app.js")), type: "text/javascript; charset=utf-8" }]
  ]);
  const handlers = {
    "/api/collect": require("../api/collect"),
    "/api/history": require("../api/history")
  };
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port");

  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    const staticFile = req.method === "GET" && staticFiles.get(pathname);
    if (staticFile) {
      res.statusCode = 200;
      res.setHeader("Content-Type", staticFile.type);
      res.end(staticFile.body);
      return;
    }

    const handler = handlers[pathname];
    if (!handler) return sendError(res, 404, "Not found");

    res.status = function status(code) {
      this.statusCode = code;
      return this;
    };

    try {
      await handler(req, res);
    } catch (error) {
      console.error(`Local API handler failed for ${pathname}`, error);
      if (!res.headersSent) sendError(res, 500, "Local API handler failed; see server output");
      else res.end();
    }
  });

  server.on("error", (error) => {
    console.error("Local dev server failed", error);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Local API server listening at http://127.0.0.1:${port}`);
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
