// packages/hardhat/deploy/00_deploy_contracts.ts

import { HardhatRuntimeEnvironment } from "hardhat/types";
import { DeployFunction } from "hardhat-deploy/types";

const deployContracts: DeployFunction = async function (
  hre: HardhatRuntimeEnvironment
) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  console.log("\n🚀 Deploying Settlement Protocol contracts...\n");
  console.log("Deployer:", deployer);

  // 1. Deploy MockToken (or reuse)
  const mockToken = await deploy("MockToken", {
    from: deployer,
    args: ["Settlement Token", "STK", 18],
    log: true,
    autoMine: true,
  });
  console.log("✅ MockToken deployed to:", mockToken.address);

  // 2. Deploy MockOracles (or reuse)
  const initialPrice = hre.ethers.parseEther("100");

  const oracle1 = await deploy("MockOracle", {
    from: deployer,
    args: [initialPrice],
    log: true,
    autoMine: true,
  });
  console.log("✅ MockOracle 1 deployed to:", oracle1.address);

  const oracle2 = await deploy("MockOracle2", {
    from: deployer,
    contract: "MockOracle",
    args: [initialPrice],
    log: true,
    autoMine: true,
  });
  console.log("✅ MockOracle 2 deployed to:", oracle2.address);

  const oracle3 = await deploy("MockOracle3", {
    from: deployer,
    contract: "MockOracle",
    args: [initialPrice],
    log: true,
    autoMine: true,
  });
  console.log("✅ MockOracle 3 deployed to:", oracle3.address);

  // 3. Deploy SettlementProtocol (or reuse)
  const settlementProtocol = await deploy("SettlementProtocol", {
    from: deployer,
    args: [],
    log: true,
    autoMine: true,
  });
  console.log("✅ SettlementProtocol deployed to:", settlementProtocol.address);
  console.log("   newlyDeployed:", settlementProtocol.newlyDeployed);

  const deployerSigner = await hre.ethers.getSigner(deployer);
  const protocol = await hre.ethers.getContractAt(
    "SettlementProtocol",
    settlementProtocol.address,
    deployerSigner
  );

  if (settlementProtocol.newlyDeployed) {
    console.log("\n📋 Setting up oracles on fresh SettlementProtocol...");

    let tx;

    // 4. Add oracles
    tx = await protocol.addOracle(oracle1.address);
    await tx.wait();
    console.log("  - Oracle 1 added");

    tx = await protocol.addOracle(oracle2.address);
    await tx.wait();
    console.log("  - Oracle 2 added");

    tx = await protocol.addOracle(oracle3.address);
    await tx.wait();
    console.log("  - Oracle 3 added");

    // 5. Initialize mock oracle contracts
    const oracleContract1 = await hre.ethers.getContractAt(
      "MockOracle",
      oracle1.address,
      deployerSigner
    );
    const oracleContract2 = await hre.ethers.getContractAt(
      "MockOracle",
      oracle2.address,
      deployerSigner
    );
    const oracleContract3 = await hre.ethers.getContractAt(
      "MockOracle",
      oracle3.address,
      deployerSigner
    );

    tx = await oracleContract1.updatePrice(hre.ethers.parseEther("100"));
    await tx.wait();

    tx = await oracleContract2.updatePrice(hre.ethers.parseEther("101"));
    await tx.wait();

    tx = await oracleContract3.updatePrice(hre.ethers.parseEther("99"));
    await tx.wait();

    console.log("  - Mock oracle prices initialized");

    // 6. Initialize protocol’s internal oracle prices
    tx = await protocol.updateOraclePrice(0, hre.ethers.parseEther("100"));
    await tx.wait();

    tx = await protocol.updateOraclePrice(1, hre.ethers.parseEther("101"));
    await tx.wait();

    tx = await protocol.updateOraclePrice(2, hre.ethers.parseEther("99"));
    await tx.wait();

    console.log("  - Protocol oracle prices updated");
  } else {
    console.log(
      "\n📋 SettlementProtocol already exists on this network; skipping oracle setup"
    );
  }

  console.log("\n✅ Deployment complete!\n");
  console.log("Contract Addresses:");
  console.log("==================");
  console.log("MockToken:", mockToken.address);
  console.log("MockOracle1:", oracle1.address);
  console.log("MockOracle2:", oracle2.address);
  console.log("MockOracle3:", oracle3.address);
  console.log("SettlementProtocol:", settlementProtocol.address);
  console.log("");
};

export default deployContracts;

deployContracts.tags = ["all", "settlement"];
