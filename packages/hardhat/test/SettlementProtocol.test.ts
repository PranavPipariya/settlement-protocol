import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, mine } from "@nomicfoundation/hardhat-network-helpers";

describe("SettlementProtocol", function () {
  async function deployFixture() {
    const [owner, sender, receiver, disputer] = await ethers.getSigners();

    // Deploy MockToken
    const MockToken = await ethers.getContractFactory("MockToken");
    const token = await MockToken.deploy("Settlement Token", "STK", 18);

    // Deploy MockOracles
    const MockOracle = await ethers.getContractFactory("MockOracle");
    const initialPrice = ethers.parseEther("100");
    const oracle1 = await MockOracle.deploy(initialPrice);
    const oracle2 = await MockOracle.deploy(initialPrice);
    const oracle3 = await MockOracle.deploy(initialPrice);

    // Deploy SettlementProtocol
    const SettlementProtocol = await ethers.getContractFactory("SettlementProtocol");
    const protocol = await SettlementProtocol.deploy();

    // Setup: Add oracles
    await protocol.addOracle(await oracle1.getAddress());
    await protocol.addOracle(await oracle2.getAddress());
    await protocol.addOracle(await oracle3.getAddress());

    // Setup oracle prices
    await protocol.updateOraclePrice(0, ethers.parseEther("100"));
    await protocol.updateOraclePrice(1, ethers.parseEther("101"));
    await protocol.updateOraclePrice(2, ethers.parseEther("99"));

    // Mint tokens to sender
    await token.mint(sender.address, ethers.parseEther("10000"));

    // Approve protocol
    await token.connect(sender).approve(await protocol.getAddress(), ethers.parseEther("10000"));

    return { protocol, token, oracle1, oracle2, oracle3, owner, sender, receiver, disputer };
  }

  describe("Deployment", function () {
    it("Should deploy all contracts successfully", async function () {
      const { protocol, token, oracle1, oracle2, oracle3 } = await loadFixture(deployFixture);
      expect(await protocol.getAddress()).to.be.properAddress;
      expect(await token.getAddress()).to.be.properAddress;
      expect(await oracle1.getAddress()).to.be.properAddress;
    });

    it("Should have 3 oracles configured", async function () {
      const { protocol } = await loadFixture(deployFixture);
      expect(await protocol.getOracleCount()).to.equal(3);
    });
  });

  describe("INVARIANT-1: No Double Settlement", function () {
    it("Should prevent settling the same trade twice", async function () {
      const { protocol, token, sender, receiver } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      // Commit
      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      // Reveal
      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );

      // Validate
      await protocol.validate(tradeId!);

      // Settle once
      await protocol.settle(tradeId!);

      // Try to settle again - should fail
      await expect(protocol.settle(tradeId!))
        .to.be.revertedWith("Invalid trade state");
    });
  });

  describe("INVARIANT-2: Balance Conservation", function () {
    it("Should transfer exact amount from sender to receiver", async function () {
      const { protocol, token, sender, receiver } = await loadFixture(deployFixture);

      const amount = ethers.parseEther("100");
      const senderBalanceBefore = await token.balanceOf(sender.address);
      const receiverBalanceBefore = await token.balanceOf(receiver.address);

      const secret = ethers.randomBytes(32);
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      // Complete full flow
      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );
      await protocol.validate(tradeId!);
      await protocol.settle(tradeId!);

      const senderBalanceAfter = await token.balanceOf(sender.address);
      const receiverBalanceAfter = await token.balanceOf(receiver.address);

      expect(senderBalanceBefore - senderBalanceAfter).to.equal(amount);
      expect(receiverBalanceAfter - receiverBalanceBefore).to.equal(amount);
    });
  });

  describe("INVARIANT-3: Commit Before Reveal", function () {
    it("Should reject reveal with wrong hash", async function () {
      const { protocol, token, sender, receiver } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const wrongSecret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      // Try to reveal with wrong secret
      await expect(
        protocol.connect(sender).reveal(
          tradeId!,
          receiver.address,
          await token.getAddress(),
          amount,
          wrongSecret
        )
      ).to.be.revertedWith("Hash mismatch");
    });

    it("Should reject reveal from non-sender", async function () {
      const { protocol, token, sender, receiver, disputer } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      // Try to reveal from different account
      await expect(
        protocol.connect(disputer).reveal(
          tradeId!,
          receiver.address,
          await token.getAddress(),
          amount,
          secret
        )
      ).to.be.revertedWith("Not trade sender");
    });
  });

  describe("INVARIANT-4: Finality Irreversible", function () {
    it("Should prevent any changes after finalization", async function () {
      const { protocol, token, sender, receiver } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );
      await protocol.validate(tradeId!);
      await protocol.settle(tradeId!);

      // Mine blocks to pass dispute window + finality delay
      await mine(100);

      await protocol.finalize(tradeId!);

      // Try to dispute after finalization - should fail due to wrong state
      await expect(
        protocol.dispute(tradeId!, "Test dispute", ethers.parseEther("50"))
      ).to.be.revertedWith("Invalid trade state");
    });
  });

  describe("INVARIANT-5: Oracle Bounds", function () {
    it("Should calculate median price correctly", async function () {
      const { protocol } = await loadFixture(deployFixture);

      const [median, count] = await protocol.getCurrentMedianPrice();
      expect(count).to.equal(3);
      // Median of 99, 100, 101 should be 100
      expect(median).to.equal(ethers.parseEther("100"));
    });

    it("Should require minimum oracles for validation", async function () {
      const { protocol, token, sender, receiver, owner } = await loadFixture(deployFixture);

      // Deactivate 2 oracles to fall below minimum
      await protocol.deactivateOracle(0);
      await protocol.deactivateOracle(1);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );

      // Validation should fail with insufficient oracles
      await expect(protocol.validate(tradeId!))
        .to.be.revertedWith("Insufficient valid oracles");
    });
  });

  describe("Fair Ordering (Commit-Reveal)", function () {
    it("Should assign unique order to each commit", async function () {
      const { protocol, token, sender, receiver } = await loadFixture(deployFixture);

      const secret1 = ethers.randomBytes(32);
      const secret2 = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");

      const commitHash1 = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret1]
        )
      );

      const commitHash2 = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret2]
        )
      );

      const tx1 = await protocol.connect(sender).commit(commitHash1);
      const receipt1 = await tx1.wait();
      const tradeId1 = receipt1?.logs[0].topics[1];

      const tx2 = await protocol.connect(sender).commit(commitHash2);
      const receipt2 = await tx2.wait();
      const tradeId2 = receipt2?.logs[0].topics[1];

      const order1 = await protocol.commitOrder(tradeId1!);
      const order2 = await protocol.commitOrder(tradeId2!);

      expect(order2).to.equal(order1 + 1n);
    });
  });

  describe("Dispute Mechanism", function () {
    it("Should allow dispute within dispute window", async function () {
      const { protocol, token, sender, receiver, disputer } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );
      await protocol.validate(tradeId!);
      await protocol.settle(tradeId!);

      // Dispute with a proposed price that deviates >30%
      await expect(
        protocol.connect(disputer).dispute(
          tradeId!,
          "Oracle reported incorrect price",
          ethers.parseEther("50") // 50% deviation from 100
        )
      ).to.emit(protocol, "DisputeRaised");
    });

    it("Should reject dispute after dispute window", async function () {
      const { protocol, token, sender, receiver, disputer } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );
      await protocol.validate(tradeId!);
      await protocol.settle(tradeId!);

      // Mine blocks past dispute window
      await mine(51);

      await expect(
        protocol.connect(disputer).dispute(
          tradeId!,
          "Oracle reported incorrect price",
          ethers.parseEther("50")
        )
      ).to.be.revertedWith("Dispute window expired");
    });
  });

  describe("Partial Finality", function () {
    it("Should require dispute window to pass before finalization", async function () {
      const { protocol, token, sender, receiver } = await loadFixture(deployFixture);

      const secret = ethers.randomBytes(32);
      const amount = ethers.parseEther("100");
      const commitHash = ethers.keccak256(
        ethers.solidityPacked(
          ["address", "address", "address", "uint256", "bytes32"],
          [sender.address, receiver.address, await token.getAddress(), amount, secret]
        )
      );

      const tx = await protocol.connect(sender).commit(commitHash);
      const receipt = await tx.wait();
      const tradeId = receipt?.logs[0].topics[1];

      await protocol.connect(sender).reveal(
        tradeId!,
        receiver.address,
        await token.getAddress(),
        amount,
        secret
      );
      await protocol.validate(tradeId!);
      await protocol.settle(tradeId!);

      // Try to finalize immediately - should fail
      await expect(protocol.finalize(tradeId!))
        .to.be.revertedWith("Dispute window active");
    });
  });
});
