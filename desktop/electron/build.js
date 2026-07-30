const { build } = require("electron-builder");
build({
  config: {
    appId: "com.zinemotion.zio-visualizer",
    productName: "ZioUnified Visualizer",
    directories: { output: "dist" },
    files: ["main.js", "preload.js", "../Desktop_Visualizer/**/*"],
    win: { target: ["nsis"] },
    nsis: { oneClick: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true, createStartMenuShortcut: true },
  },
}).then(() => console.log("Build complete!")).catch((err) => { console.error(err); process.exit(1); });
