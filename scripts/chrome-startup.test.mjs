import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import test from "node:test";

const execute = promisify(execFile);

for (const name of ["capture", "drive", "turn-check"]) {
  test(`${name} removes its profile when Chrome exits before startup`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "anatomy-chrome-startup-"));
    let profile;
    try {
      const binary = join(directory, "chrome");
      const receipt = join(directory, "profile.txt");
      await writeFile(join(directory, "figure.html"), "<!doctype html>");
      const preload = [];
      if (process.platform === "win32") {
        // Windows cannot execute the POSIX stub. Substitute a real Node child
        // only for the fixture binary, keeping the actual profile argument.
        const shim = join(directory, "spawn.cjs");
        await writeFile(binary, `
          const prefix = "--user-data-dir=";
          const flag = process.argv.find(arg => arg.startsWith(prefix));
          require("node:fs").writeFileSync(process.env.ANATOMY_PROFILE_RECEIPT, flag.slice(prefix.length));
          process.exit(7);
        `);
        await writeFile(shim, `
          const child = require("node:child_process");
          const spawn = child.spawn;
          child.spawn = (file, args, options) => {
            if (file !== process.env.CHROME_PATH) return spawn(file, args, options);
            return spawn(process.execPath, [file, ...args], options);
          };
          require("node:module").syncBuiltinESMExports();
        `);
        preload.push("--require", shim);
      } else {
        await writeFile(binary, '#!/bin/sh\nfor arg in "$@"; do\n  case "$arg" in --user-data-dir=*) printf "%s" "${arg#--user-data-dir=}" > "$ANATOMY_PROFILE_RECEIPT";; esac\ndone\nexit 7\n');
        await chmod(binary, 0o755);
      }
      const started = performance.now();
      let result;
      try {
        await execute(process.execPath, [...preload, fileURLToPath(new URL(`${name}.mjs`, import.meta.url)), join(directory, "figure.html"), ...(name === "drive" ? ["[]"] : name === "turn-check" ? ["--lines"] : [])], { timeout: 30000, env: { ...process.env, CHROME_PATH: binary, ANATOMY_PROFILE_RECEIPT: receipt } });
      } catch (error) {
        result = error;
      }
      profile = await readFile(receipt, "utf8");
      assert.equal(result?.code, 1);
      await assert.rejects(access(profile), { code: "ENOENT" });
      assert.ok(performance.now() - started < 10000);
      assert.match(result.stderr, /Chrome exited before startup.*7/);
    } finally {
      if (profile) await rm(profile, { recursive: true, force: true });
      await rm(directory, { recursive: true, force: true });
    }
  });
}
