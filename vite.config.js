const { resolve } = require("node:path");
const { serveAssets } = require("./dist/ui/data/assets.js");
const { serveConfig } = require("./dist/ui/config.js");
const { IngestionService } = require("./dist/ingestion/ingestion");

/** @type {import("vite").UserConfig} */
module.exports = {
    base: "./",
    server: {
        host: "127.0.0.1",
        watch: { ignored: ["**/config/*.toml"] }
    },
    plugins: [{
        name: "assets-config",
        configureServer(server) {
            const backend = new IngestionService(resolve("db/db.sqlite"), true, resolve("logs"), resolve("models"));
            server.middlewares.use("/api/metrics", backend.serve.bind(backend));
            server.httpServer.once("close", () => void backend.close());
            server.middlewares.use("/api/assets", serveAssets.bind(null, resolve("public/config/assets.toml")));
            for (const name of ["ui", "layout", "scenarios"])
                server.middlewares.use(`/api/${name}`, serveConfig.bind(null, resolve(`public/config/${name}.toml`)));
        }
    }],
    build: {
        outDir: "dist/web",
        rolldownOptions: {
            input: {
                app: resolve("index.html"),
                tray: resolve("public/views/tray-menu.html"),
            }
        }
    }
};