import { existsSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Missing local files can terminate Chrome on Windows before it reports
// a navigation error. Validate before creating the temporary profile.
export function navigationURL(target) {
  const url = /^https?:|^file:/.test(target) ? target : pathToFileURL(target).href;
  if (url.startsWith("file:") && !existsSync(new URL(url))) {
    throw new Error("Navigation failed: net::ERR_FILE_NOT_FOUND");
  }
  return url;
}

export async function chromePort(chrome, profile) {
  try {
    return await new Promise((done, fail) => {
      let text = "";
      const clean = () => {
        clearTimeout(timer);
        chrome.stderr.off("data", data);
        chrome.off("error", error);
        chrome.off("exit", exited);
      };
      const error = (cause) => {
        clean();
        fail(cause);
      };
      const exited = (code, signal) => error(new Error(`Chrome exited before startup: ${code ?? signal}`));
      const data = (chunk) => {
        text += chunk;
        const match = text.match(/DevTools listening on ws:\/\/[^:]+:(\d+)\//);
        if (match) {
          clean();
          done(Number(match[1]));
        }
      };
      const timer = setTimeout(() => error(new Error("Chrome did not start")), 20000);
      chrome.stderr.on("data", data);
      chrome.on("error", error);
      chrome.on("exit", exited);
    });
  } catch (error) {
    chrome.kill("SIGKILL");
    rmSync(profile, { recursive: true, force: true });
    throw error;
  }
}
