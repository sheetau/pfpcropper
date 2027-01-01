import { createHash } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdir, unlink } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";

const restart = "R";
const timeout = 10000;

// A local IPC endpoint per checkout, independent of the HTTP host and port.
function endpoint(cacheDir) {
  if (process.platform !== "win32") return join(cacheDir, "dev.sock");
  const id = createHash("sha256").update(cacheDir.toLowerCase()).digest("hex");
  return `\\\\.\\pipe\\vite-${id}`;
}

async function stopPrevious(path) {
  const socket = createConnection(path);
  socket.setTimeout(timeout, () => socket.destroy(new Error("Dev server shutdown timed out.")));
  try {
    await once(socket, "connect");
    socket.write(restart);
    socket.resume();
    await once(socket, "end");
  } catch (error) {
    if (error.code === "ENOENT") return;
    if (error.code === "ECONNREFUSED" && process.platform !== "win32" && (await lstat(path)).isSocket()) {
      // Unix sockets can survive an unclean exit.
      await unlink(path);
      return;
    }
    throw error;
  } finally {
    socket.destroy();
  }
}

export const devHandoff = {
  name: "dev-handoff",
  configureServer: {
    // Finish the handoff before Vite checks its project lock.
    order: "pre",
    async handler(server) {
      // Include direct Vite CLI launches, but leave embedded servers alone.
      const cli = /[\\/](?:vite[\\/]bin[\\/]vite\.js|\.bin[\\/]vite)$/i;
      if (!server.httpServer || !cli.test(process.argv[1])) return;
      const { cacheDir, logger } = server.config;
      const path = endpoint(cacheDir);
      // Vite reloads its config in the same process on a server restart.
      const key = Symbol.for(path);
      if (globalThis[key]) return;

      await mkdir(cacheDir, { recursive: true });
      await stopPrevious(path);
      const channel = createServer((socket) => {
        socket.on("error", () => socket.destroy());
        socket.setTimeout(timeout, () => socket.destroy());
        socket.once("data", async (request) => {
          if (request.toString() !== restart) return socket.destroy();
          socket.setTimeout(0);
          logger.info("Stopping dev server for a new session.");
          try {
            await server.close();
          } catch (error) {
            logger.error(error.message);
            process.exitCode = 1;
          }
          channel.close();
          socket.end(() => process.exit());
        });
      });
      channel.listen(path);
      await once(channel, "listening");
      globalThis[key] = channel.unref();
    },
  },
};
