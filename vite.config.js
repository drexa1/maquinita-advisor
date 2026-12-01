const {resolve} = require("node:path");

module.exports = {
    base: "./",
    server: {host: "127.0.0.1"},
    build: {
        outDir: "dist/web",
        rolldownOptions: {
            input: {
                app: resolve("index.html"),
                tray: resolve("pages/tray-menu.html"),
            },
        },
    },
};
