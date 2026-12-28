/**
 * Start the local blockchain (Anvil) with its state saved to disk, so projects, budgets and
 * transactions survive a restart. Hardhat's own node is memory-only and loses everything.
 *
 * Same port (8545), chain ID (31337) and test accounts as `hardhat node`.
 * To start a completely fresh chain, stop the node and delete `contracts/.anvil/`.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const port = process.env.ANVIL_PORT || "8545";
const stateFile = path.resolve(
  process.env.ANVIL_STATE_FILE || path.join(__dirname, "..", ".anvil", "state.json"),
);
const backupFile = `${stateFile}.bak`;

function resolveAnvil() {
  try {
    return require.resolve("@foundry-rs/anvil-win32-amd64/bin/anvil.exe");
  } catch {
    return "anvil"; // macOS / Linux: use a Foundry install from PATH.
  }
}

function isReadableState(filePath) {
  try {
    JSON.parse(fs.readFileSync(filePath, "utf8"));
    return true;
  } catch {
    return false;
  }
}

/** Keep a last-known-good copy, and fall back to it if a crash cut a save short. */
function prepareState() {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  if (!fs.existsSync(stateFile)) {
    console.log("No saved blockchain found: starting fresh. Run deploy:local once it is up.");
    return;
  }
  if (isReadableState(stateFile)) {
    fs.copyFileSync(stateFile, backupFile);
    console.log(`Loading saved blockchain from ${stateFile}`);
    return;
  }
  if (!isReadableState(backupFile)) {
    throw new Error(`Saved blockchain is damaged and has no usable backup: ${stateFile}`);
  }
  console.warn("Saved blockchain is damaged; loading the backup from the previous start.");
  fs.renameSync(stateFile, `${stateFile}.damaged`);
  fs.copyFileSync(backupFile, stateFile);
}

prepareState();

const child = spawn(
  resolveAnvil(),
  [
    "--host", "127.0.0.1",
    "--port", port,
    "--chain-id", "31337",
    "--state", stateFile,
    "--state-interval", "5",
    "--preserve-historical-states",
  ],
  { stdio: "inherit" },
);

// Ctrl+C reaches Anvil directly; stay alive until it has finished saving.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (signal !== "SIGINT") child.kill(signal);
  });
}
child.on("error", (error) => {
  console.error(
    error.code === "ENOENT"
      ? "Anvil was not found. Run `npm --prefix contracts install`, or install Foundry."
      : error,
  );
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
