import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** In `npm run dev`, answer /api/room with the same code Vercel runs, keeping rooms in memory. */
function devRoomApi(): Plugin {
  return {
    name: "orchid-dev-room-api",
    configureServer(server) {
      server.middlewares.use("/api/room", async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const request = new Request(`http://localhost/api/room`, {
            method: req.method,
            headers: { "content-type": "application/json" },
            body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
          });
          const mod = await server.ssrLoadModule("/src/server/dev.ts");
          const response: Response = await mod.handle(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await response.text());
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: "Dev server error" }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devRoomApi()],
  server: { host: true },
});
