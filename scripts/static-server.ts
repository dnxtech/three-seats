/** A static file server for the built app. Listens on localhost only. */
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, join } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};
const FILES = new Set(["index.html", "styles.css", "app.js", "app.js.map"]);

export function serve(directory: string, port: number): Promise<Server> {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const name = path === "/" ? "index.html" : path.slice(1);
    if (!FILES.has(name)) {
      response.writeHead(404).end("Not found");
      return;
    }
    try {
      const body = await readFile(join(directory, name));
      response.writeHead(200, {
        "Content-Type": TYPES[extname(name)]!,
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(500).end("Run `npm run build` first");
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
