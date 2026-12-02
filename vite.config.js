const {resolve} = require("node:path");
const {serveAssets} = require("./dist/data/assets.js");

module.exports = {
    base: "./",
    server: {host: "127.0.0.1"},
    plugins: [{
        name: "assets-config",
        configureServer(server) {
            server.middlewares.use("/api/assets", serveAssets.bind(null, resolve("public/config/assets.toml")));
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
