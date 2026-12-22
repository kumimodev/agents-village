// Builds the zero-install demo (plain files, no server) into _site/, e.g. for GitHub Pages.
import fs from "node:fs";
const out = process.argv[2] || "_site";
if (fs.existsSync(out)) throw new Error(`${out} already exists: remove it first`);
fs.cpSync("agents/page", out, { recursive: true });
fs.cpSync("src", `${out}/village`, { recursive: true });
const page = `${out}/index.html`;
fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace('<html lang="en">', '<html lang="en" data-demo="1">').replace("Runs only on this computer. Prompts, code and file contents are never sent to the village.", 'This demo runs in your browser with made-up sessions. · <a href="https://github.com/kumimodev/agents-village">Get it on GitHub</a> · Made by <a href="https://kumimo.dev/?ref=agents-village">kumimo.dev</a>'));
fs.writeFileSync(`${out}/.nojekyll`, "");
console.log(`Demo is in ${out}/`);
