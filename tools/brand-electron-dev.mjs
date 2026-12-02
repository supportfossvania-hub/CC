import { chmodSync, cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Electron is only the development runtime. Keep its macOS identity in sync so
// the Dock and Spotlight never present the project as the Electron shell.
if (process.platform === "darwin") {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const source = path.join(root, "node_modules", "electron", "dist", "Electron.app");
  const destination = path.join(process.env.HOME, "Applications", "Civic Consequences.app");
  const icon = path.join(root, "assets", "branding", "civic-consequences.icns");
  const plist = path.join(destination, "Contents", "Info.plist");
  const executable = path.join(destination, "Contents", "MacOS", "Civic Consequences");
  const plistBuddy = "/usr/libexec/PlistBuddy";

  if (!existsSync(source) || !existsSync(icon)) {
    console.warn("Skipping macOS development branding: Electron runtime or icon is unavailable.");
    process.exit(0);
  }

  // ditto retains Electron's relative framework symlinks. Node's copy routine
  // rewrites them as absolute paths, which breaks macOS code signing.
  rmSync(destination, { recursive: true, force: true });
  execFileSync("ditto", [source, destination]);
  cpSync(icon, path.join(destination, "Contents", "Resources", "electron.icns"), { force: true });
  writeFileSync(executable, `#!/bin/sh
APP_DIR="$(dirname "$0")"
exec "$APP_DIR/Electron" "${root.replaceAll('"', '\\"')}" "$@"
`);
  chmodSync(executable, 0o755);

  const set = (key, value) => {
    try {
      execFileSync(plistBuddy, ["-c", `Set :${key} ${value}`, plist]);
    } catch {
      execFileSync(plistBuddy, ["-c", `Add :${key} string ${value}`, plist]);
    }
  };
  set("CFBundleIdentifier", "com.civicconsequences.game");
  set("CFBundleName", "Civic Consequences");
  set("CFBundleDisplayName", "Civic Consequences");
  set("CFBundleExecutable", "Civic Consequences");

  execFileSync("codesign", ["--force", "--deep", "--sign", "-", destination], { stdio: "ignore" });
  execFileSync("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", destination], { stdio: "ignore" });
  console.log(`Branded ${destination}`);
}
