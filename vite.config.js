const { resolve } = require("node:path");
const { serveAssets } = require("./dist/data/assets.js");
const { serveConfig } = require("./dist/ui/config.js");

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
            server.middlewares.use("/api/assets", serveAssets.bind(null, resolve("public/config/assets.toml")));
            for (const name of ["layout", "ui"])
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