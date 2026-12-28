const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

function writeJsonFile(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

/**
 * The Server and Client expect the contract at Account #0's first deployment address. The local
 * chain is saved between restarts, so deploying again would create a second, empty contract.
 */
async function isAlreadyDeployed(deployer) {
  const address = hre.ethers.getCreateAddress({ from: deployer.address, nonce: 0 });
  const deployedCode = await hre.ethers.provider.getCode(address);
  if (deployedCode === "0x") return false;

  const { deployedBytecode } = await hre.artifacts.readArtifact("PublicFundTracker");
  if (deployedCode !== deployedBytecode) {
    throw new Error(
      `A different contract version is already deployed at ${address}. To deploy the changed ` +
        "contract, stop the node, delete contracts/.anvil/, start it again and redeploy.",
    );
  }
  console.log(`PublicFundTracker is already deployed at ${address}; nothing to do.`);
  return true;
}

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const network = await hre.ethers.provider.getNetwork();
  const chainId = Number(network.chainId);

  if (hre.network.name === "localhost" && (await isAlreadyDeployed(deployer))) return;

  console.log(`Deploying PublicFundTracker with Account #0: ${deployer.address} (chainId=${chainId})`);

  const PublicFundTracker = await hre.ethers.getContractFactory("PublicFundTracker");
  const contract = await PublicFundTracker.deploy(deployer.address);
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  const artifact = await hre.artifacts.readArtifact("PublicFundTracker");

  const deploymentManifest = {
    contractName: artifact.contractName,
    address: contractAddress,
    owner: deployer.address,
    chainId,
    network: hre.network.name,
    deployedAt: new Date().toISOString(),
    abi: artifact.abi,
  };

  const contractsRoot = path.resolve(__dirname, "..");
  const repoRoot = path.resolve(contractsRoot, "..");

  const targets = [
    path.join(contractsRoot, "deployments", `${hre.network.name}.json`),
    path.join(repoRoot, "server", "app", "blockchain", "abi", "PublicFundTracker.json"),
    path.join(repoRoot, "client", "src", "wallet", "PublicFundTracker.json"),
  ];

  for (const target of targets) {
    writeJsonFile(target, deploymentManifest);
  }

  console.log(`PublicFundTracker deployed to: ${contractAddress}`);
  console.log(`Owner (Server Relayer):        ${await contract.owner()}`);
  console.log("Exported ABI + address manifests:");
  for (const target of targets) {
    console.log(`  - ${path.relative(repoRoot, target)}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
