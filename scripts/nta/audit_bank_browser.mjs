// Read-only route smoke test in a fresh Edge profile. Never submits an attempt.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const [origin, output] = process.argv.slice(2);
const entries = JSON.parse(await readFile("src/data/hostedPyq.json", "utf8"));
const profile = await mkdtemp(join(tmpdir(), "pyq-bank-"));
const edge = spawn(process.env["ProgramFiles(x86)"] + "/Microsoft/Edge/Application/msedge.exe", [
  "--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-pipe",
  "--user-data-dir=" + profile, "about:blank",
], { windowsHide: true, stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pending = new Map();
let next = 0, buffer = "";
edge.stdio[4].setEncoding("utf8").on("data", chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf("\0")) >= 0) {
    const msg = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    pending.get(msg.id)?.(msg);
  }
});
function call(method, params = {}, sessionId) {
  const id = ++next;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(Error(method + " timed out")); }, 20000);
    pending.set(id, msg => {
      clearTimeout(timer); pending.delete(id);
      if (msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
    });
    edge.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
}
try {
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  const evaluate = async expression => (await call("Runtime.evaluate", { expression, returnByValue: true }, sessionId)).result.value;
  await call("Page.navigate", { url: origin + "/pyqs" }, sessionId);
  for (let i = 0; i < 100 && !(await evaluate("document.querySelector('[aria-label=\"Runnable papers\"]') !== null")); i++) await delay(150);
  const bankLoaded = await evaluate("!!document.querySelector('[aria-label=\"Runnable papers\"]')");
  if (!bankLoaded) throw Error("PYQ bank did not render: " + await evaluate("document.body.innerText.slice(0,300)"));
  const rows = [];
  for (const entry of entries) {
    const path = "/test/" + entry.paperId;
    await call("Page.navigate", { url: origin + path }, sessionId);
    let loaded = false;
    for (let i = 0; i < 50 && !loaded; i++) {
      await delay(120);
      loaded = await evaluate("!!document.querySelector('.nta-exam-scope') && !!document.querySelector('fieldset[aria-label=\"Answer options\"], input[type=number], input[inputmode=decimal], input[inputmode=numeric]')");
    }
    rows.push({ paper: entry.paperId, loaded, ...(!loaded && { screen: await evaluate("document.body.innerText.slice(0,280)") }) });
  }
  await writeFile(output, JSON.stringify(rows, null, 2));
  console.log(rows.filter(row => row.loaded).length, "of", rows.length, "paper routes rendered");
} finally { edge.kill(); }
