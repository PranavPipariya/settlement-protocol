"use client";

import { useState, useEffect } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  useAccount,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
  usePublicClient,
} from "wagmi";
import { parseEther, formatEther, keccak256, encodePacked } from "viem";

// Contract ABIs (simplified for demo)
const SETTLEMENT_ABI = [
  {
    name: "commit",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "commitHash", type: "bytes32" }],
    outputs: [{ name: "tradeId", type: "bytes32" }],
  },
  {
    name: "reveal",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tradeId", type: "bytes32" },
      { name: "receiver", type: "address" },
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "secret", type: "bytes32" },
    ],
    outputs: [],
  },
  {
    name: "validate",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "tradeId", type: "bytes32" }],
    outputs: [],
  },
  {
    name: "settle",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "tradeId", type: "bytes32" }],
    outputs: [],
  },
  {
    name: "finalize",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "tradeId", type: "bytes32" }],
    outputs: [],
  },
  {
    name: "dispute",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tradeId", type: "bytes32" },
      { name: "reason", type: "string" },
      { name: "proposedPrice", type: "uint256" },
    ],
    outputs: [],
  },
  {
    name: "getTrade",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tradeId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "commitHash", type: "bytes32" },
          { name: "sender", type: "address" },
          { name: "receiver", type: "address" },
          { name: "token", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "oraclePrice", type: "uint256" },
          { name: "commitBlock", type: "uint256" },
          { name: "revealBlock", type: "uint256" },
          { name: "settleBlock", type: "uint256" },
          { name: "commitTimestamp", type: "uint256" },
          { name: "state", type: "uint8" },
          { name: "disputed", type: "bool" },
        ],
      },
    ],
  },
  {
    name: "generateCommitHash",
    type: "function",
    stateMutability: "pure",
    inputs: [
      { name: "sender", type: "address" },
      { name: "receiver", type: "address" },
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "secret", type: "bytes32" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    name: "getCurrentMedianPrice",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "median", type: "uint256" },
      { name: "count", type: "uint256" },
    ],
  },
  {
    name: "getTradeCount",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    // auto-generated getter for public tradeIds[]
    name: "tradeIds",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "", type: "uint256" }],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    name: "canFinalize",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tradeId", type: "bytes32" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    name: "canDispute",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tradeId", type: "bytes32" }],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

const TOKEN_ABI = [
  {
    name: "approve",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    name: "faucet",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
  },
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

// State mapping
const STATE_NAMES = [
  "NONE",
  "COMMITTED",
  "REVEALED",
  "VALIDATED",
  "SETTLED",
  "FINALIZED",
  "DISPUTED",
  "RESOLVED",
];

// Contract addresses - UPDATE THESE AFTER DEPLOYMENT
const CONTRACTS = {
  31337: {
    settlement: "0x5FbDB2315678afecb367f032d93F642f64180aa3" as `0x${string}`,
    token: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512" as `0x${string}`,
  },
  11155111: {
    // Sepolia
    settlement: "0x3A576e69E8E9B56E498659B6a223C72aC885533F" as `0x${string}`, // SettlementProtocol
    token: "0xF23f4423Fe5a6cea0F66b08f6e5Ee14aE99D44A3" as `0x${string}`, // MockToken
  },
};

export default function Home() {
  const { address, isConnected, chain } = useAccount();
  const publicClient = usePublicClient();

  const [currentStep, setCurrentStep] = useState(0);
  const [tradeId, setTradeId] = useState<`0x${string}` | null>(null);
  const [secret, setSecret] = useState<`0x${string}` | null>(null);

  // Form state
  const [receiver, setReceiver] = useState("");
  const [amount, setAmount] = useState("100");
  const [logs, setLogs] = useState<string[]>([]);

  // History
  const [tradeHistory, setTradeHistory] = useState<
    {
      id: `0x${string}`;
      sender: string;
      receiver: string;
      amount: bigint;
      state: number;
    }[]
  >([]);

  const chainId = chain?.id || 31337;
  const contracts =
    CONTRACTS[chainId as keyof typeof CONTRACTS] || CONTRACTS[31337];

  // Add log
  const addLog = (msg: string) => {
    setLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  const {
    writeContract: writeCommit,
    data: commitHash,
    isPending: isCommitting,
  } = useWriteContract();
  const {
    writeContract: writeReveal,
    data: revealHash,
    isPending: isRevealing,
  } = useWriteContract();
  const {
    writeContract: writeValidate,
    data: validateHash,
    isPending: isValidating,
  } = useWriteContract();
  const {
    writeContract: writeSettle,
    data: settleHash,
    isPending: isSettling,
  } = useWriteContract();
  const {
    writeContract: writeFinalize,
    data: finalizeHash,
    isPending: isFinalizing,
  } = useWriteContract();
  const {
    writeContract: writeApprove,
    data: approveHash,
    isPending: isApproving,
  } = useWriteContract();
  const {
    writeContract: writeFaucet,
    data: faucetHash,
    isPending: isFauceting,
  } = useWriteContract();
  const {
    writeContract: writeDispute,
    data: disputeHash,
    isPending: isDisputing,
  } = useWriteContract();

  const { isSuccess: commitSuccess, data: commitReceipt } =
    useWaitForTransactionReceipt({ hash: commitHash });
  const { isSuccess: revealSuccess } = useWaitForTransactionReceipt({
    hash: revealHash,
  });
  const { isSuccess: validateSuccess } = useWaitForTransactionReceipt({
    hash: validateHash,
  });
  const { isSuccess: settleSuccess } = useWaitForTransactionReceipt({
    hash: settleHash,
  });
  const { isSuccess: finalizeSuccess } = useWaitForTransactionReceipt({
    hash: finalizeHash,
  });
  const { isSuccess: approveSuccess } = useWaitForTransactionReceipt({
    hash: approveHash,
  });
  const { isSuccess: faucetSuccess } = useWaitForTransactionReceipt({
    hash: faucetHash,
  });
  const { isSuccess: disputeSuccess } = useWaitForTransactionReceipt({
    hash: disputeHash,
  });

  const { data: canFinalize } = useReadContract({
    address: contracts.settlement,
    abi: SETTLEMENT_ABI,
    functionName: "canFinalize",
    args: tradeId ? [tradeId] : undefined,
    query: { enabled: !!tradeId },
  });

  // Read trade state
  const { data: tradeData, refetch: refetchTrade } = useReadContract({
    address: contracts.settlement,
    abi: SETTLEMENT_ABI,
    functionName: "getTrade",
    args: tradeId ? [tradeId] : undefined,
    query: { enabled: !!tradeId },
  });

  // Read token balance
  const { data: tokenBalance, refetch: refetchBalance } = useReadContract({
    address: contracts.token,
    abi: TOKEN_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  // Read trade count (for history)
  const { data: tradeCount } = useReadContract({
    address: contracts.settlement,
    abi: SETTLEMENT_ABI,
    functionName: "getTradeCount",
    args: [],
    query: { enabled: !!contracts.settlement },
  });

  // Handle commit success - extract tradeId from logs
  useEffect(() => {
    if (commitSuccess && commitReceipt) {
      const newTradeId = commitReceipt.logs[0]?.topics[1] as `0x${string}`;
      if (newTradeId) {
        setTradeId(newTradeId);
        setCurrentStep(1);
        addLog(`✅ COMMIT successful! TradeId: ${newTradeId.slice(0, 10)}...`);
      }
    }
  }, [commitSuccess, commitReceipt]);

  useEffect(() => {
    if (revealSuccess) {
      setCurrentStep(2);
      addLog("✅ REVEAL successful!");
      refetchTrade();
    }
  }, [revealSuccess, refetchTrade]);

  useEffect(() => {
    if (validateSuccess) {
      setCurrentStep(3);
      addLog("✅ VALIDATE successful!");
      refetchTrade();
    }
  }, [validateSuccess, refetchTrade]);

  useEffect(() => {
    if (settleSuccess) {
      setCurrentStep(4);
      addLog("✅ SETTLE successful! Tokens transferred.");
      refetchTrade();
      refetchBalance();
    }
  }, [settleSuccess, refetchTrade, refetchBalance]);

  useEffect(() => {
    if (finalizeSuccess) {
      setCurrentStep(5);
      addLog("✅ FINALIZE successful! Trade is now permanent.");
      refetchTrade();
    }
  }, [finalizeSuccess, refetchTrade]);

  useEffect(() => {
    if (approveSuccess) {
      addLog("✅ Token approval successful!");
    }
  }, [approveSuccess]);

  useEffect(() => {
    if (faucetSuccess) {
      addLog("✅ Faucet successful! Tokens received.");
      refetchBalance();
    }
  }, [faucetSuccess, refetchBalance]);

  // Sync steps with on-chain trade state (in case of refresh / console finalize)
  useEffect(() => {
    if (!tradeData) return;
    const s = Number((tradeData as any).state);
    if (s >= 1 && currentStep < 1) setCurrentStep(1);
    if (s >= 2 && currentStep < 2) setCurrentStep(2);
    if (s >= 3 && currentStep < 3) setCurrentStep(3);
    if (s >= 4 && currentStep < 4) setCurrentStep(4);
    if (s >= 5 && currentStep < 5) {
      setCurrentStep(5);
      addLog("✅ FINALIZE detected on-chain! Trade is now permanent.");
    }
  }, [tradeData, currentStep]);

  // Generate random secret
  const generateSecret = (): `0x${string}` => {
    const randomBytes = new Uint8Array(32);
    crypto.getRandomValues(randomBytes);
    return `0x${Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")}` as `0x${string}`;
  };

  // Handle Commit
  const handleCommit = async () => {
    if (!address || !receiver || !amount) return;

    const newSecret = generateSecret();
    setSecret(newSecret);

    const commitHash = keccak256(
      encodePacked(
        ["address", "address", "address", "uint256", "bytes32"],
        [
          address,
          receiver as `0x${string}`,
          contracts.token,
          parseEther(amount),
          newSecret,
        ]
      )
    );

    addLog(`📝 Submitting COMMIT with hash: ${commitHash.slice(0, 10)}...`);

    writeCommit({
      address: contracts.settlement,
      abi: SETTLEMENT_ABI,
      functionName: "commit",
      args: [commitHash],
    });
  };

  // Handle Reveal
  const handleReveal = async () => {
    if (!tradeId || !secret || !receiver || !amount) return;

    addLog("🔓 Submitting REVEAL...");

    writeReveal({
      address: contracts.settlement,
      abi: SETTLEMENT_ABI,
      functionName: "reveal",
      args: [
        tradeId,
        receiver as `0x${string}`,
        contracts.token,
        parseEther(amount),
        secret,
      ],
    });
  };

  // Handle Validate
  const handleValidate = async () => {
    if (!tradeId) return;
    addLog("🔍 Submitting VALIDATE (checking oracle prices)...");
    writeValidate({
      address: contracts.settlement,
      abi: SETTLEMENT_ABI,
      functionName: "validate",
      args: [tradeId],
    });
  };

  // Handle Settle
  const handleSettle = async () => {
    if (!tradeId) return;
    addLog("💰 Submitting SETTLE (transferring tokens)...");
    writeSettle({
      address: contracts.settlement,
      abi: SETTLEMENT_ABI,
      functionName: "settle",
      args: [tradeId],
    });
  };

  // Handle Finalize
  const handleFinalize = async () => {
    if (!tradeId) return;
    addLog("🔒 Submitting FINALIZE...");
    writeFinalize({
      address: contracts.settlement,
      abi: SETTLEMENT_ABI,
      functionName: "finalize",
      args: [tradeId],
    });
  };

  // Handle Dispute
  const handleDispute = () => {
    if (!tradeId) return;

    if (!tradeData || Number((tradeData as any).state) !== 4) {
      addLog("⚠️ Cannot dispute: trade must be SETTLED first.");
      return;
    }

    addLog("⚠️ Raising dispute: oracle price deviated by >30% (demo)...");

    writeDispute({
      address: contracts.settlement,
      abi: SETTLEMENT_ABI,
      functionName: "dispute",
      args: [
        tradeId,
        "Demo dispute: oracle price off by >30%", // reason
        parseEther("200"), // proposedPrice (far from ~100)
      ],
    });
  };

  useEffect(() => {
    if (disputeSuccess) {
      addLog("⚠️ DISPUTE raised! Trade moved to DISPUTED state.");
      refetchTrade();
    }
  }, [disputeSuccess, refetchTrade]);

  // Handle Approve
  const handleApprove = () => {
    addLog("🔐 Approving tokens...");
    writeApprove({
      address: contracts.token,
      abi: TOKEN_ABI,
      functionName: "approve",
      args: [contracts.settlement, parseEther("10000")],
    });
  };

  // Handle Faucet
  const handleFaucet = () => {
    addLog("🚰 Getting tokens from faucet...");
    writeFaucet({
      address: contracts.token,
      abi: TOKEN_ABI,
      functionName: "faucet",
      args: [parseEther("1000")],
    });
  };

  // Auto-progress through steps (validate -> settle)
  useEffect(() => {
    if (currentStep === 2 && tradeData) {
      const timer = setTimeout(() => handleValidate(), 2000);
      return () => clearTimeout(timer);
    }
    if (currentStep === 3 && tradeData) {
      const timer = setTimeout(() => handleSettle(), 2000);
      return () => clearTimeout(timer);
    }
  }, [currentStep, tradeData]);

  // Load trade history (last N trades involving this wallet)
  useEffect(() => {
    if (!publicClient || !address || !tradeCount) return;

    const loadHistory = async () => {
      try {
        const total = Number(tradeCount);
        if (total === 0) {
          setTradeHistory([]);
          return;
        }

        const MAX_TRADES = 10;
        const count = Math.min(total, MAX_TRADES);

        const indices = Array.from({ length: count }, (_, i) =>
          BigInt(total - 1 - i)
        );

        const ids = await Promise.all(
          indices.map((i) =>
            publicClient.readContract({
              address: contracts.settlement,
              abi: SETTLEMENT_ABI,
              functionName: "tradeIds",
              args: [i],
            })
          )
        );

        const trades = await Promise.all(
          ids.map((id) =>
            publicClient.readContract({
              address: contracts.settlement,
              abi: SETTLEMENT_ABI,
              functionName: "getTrade",
              args: [id as `0x${string}`],
            })
          )
        );

        const lower = address.toLowerCase();
        const merged = trades
          .map((t, idx) => {
            const trade: any = t;
            return {
              id: ids[idx] as `0x${string}`,
              sender: trade.sender as string,
              receiver: trade.receiver as string,
              amount: trade.amount as bigint,
              state: Number(trade.state),
            };
          })
          .filter(
            (t) =>
              t.sender.toLowerCase() === lower ||
              t.receiver.toLowerCase() === lower
          );

        setTradeHistory(merged);
      } catch (err) {
        console.error("Failed to load trade history", err);
      }
    };

    loadHistory();
  }, [publicClient, address, tradeCount, contracts.settlement]);

  // Step indicator component
  const StepIndicator = ({
    step,
    label,
    current,
  }: {
    step: number;
    label: string;
    current: number;
  }) => {
    const isComplete = current > step || (current === 5 && step === 5);
    const isActive = !isComplete && current === step;

    return (
      <div className="flex items-center gap-2">
        <div
          className={`step-check ${
            isComplete
              ? "step-complete"
              : isActive
              ? "step-active"
              : "step-pending"
          }`}
        >
          {isComplete ? "✓" : step + 1}
        </div>
        <span
          className={
            isComplete
              ? "text-green-400"
              : isActive
              ? "text-blue-400"
              : "text-gray-500"
          }
        >
          {label}
        </span>
      </div>
    );
  };

  return (
    <main className="min-h-screen p-8">
      {/* Header */}
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold text-white">Settlement Protocol</h1>
          <p className="text-gray-400">
            Adversarial-Resilient On-Chain Settlement Demo
          </p>
        </div>
        <ConnectButton />
      </div>

      {/* Step Progress */}
      <div className="bg-base-200 rounded-lg p-4 mb-8">
        <div className="flex justify-between items-center">
          <StepIndicator step={0} label="COMMIT" current={currentStep} />
          <div className="flex-1 h-0.5 bg-gray-600 mx-2" />
          <StepIndicator step={1} label="REVEAL" current={currentStep} />
          <div className="flex-1 h-0.5 bg-gray-600 mx-2" />
          <StepIndicator step={2} label="VALIDATE" current={currentStep} />
          <div className="flex-1 h-0.5 bg-gray-600 mx-2" />
          <StepIndicator step={3} label="SETTLE" current={currentStep} />
          <div className="flex-1 h-0.5 bg-gray-600 mx-2" />
          <StepIndicator step={4} label="FINALIZE" current={currentStep} />
          <div className="flex-1 h-0.5 bg-gray-600 mx-2" />
          <StepIndicator step={5} label="DONE" current={currentStep} />
        </div>
      </div>

      {!isConnected ? (
        <div className="text-center py-20">
          <p className="text-xl text-gray-400 mb-4">
            Connect your wallet to start
          </p>
        </div>
      ) : (
        <>
          {/* Token Info */}
          <div className="bg-base-200 rounded-lg p-4 mb-8 flex gap-4 items-center">
            <div>
              <span className="text-gray-400">Token Balance: </span>
              <span className="text-white font-bold">
                {tokenBalance ? formatEther(tokenBalance) : "0"} STK
              </span>
            </div>
            <button
              onClick={handleFaucet}
              disabled={isFauceting}
              className="btn btn-sm btn-primary"
            >
              {isFauceting ? "..." : "Get Test Tokens"}
            </button>
            <button
              onClick={handleApprove}
              disabled={isApproving}
              className="btn btn-sm btn-secondary"
            >
              {isApproving ? "..." : "Approve Protocol"}
            </button>
          </div>

          {/* Two Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* COMMIT Card */}
            <div className="card-gradient rounded-xl p-6">
              <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                <span
                  className={`step-check ${
                    currentStep >= 1 ? "step-complete" : "step-active"
                  }`}
                >
                  1
                </span>
                COMMIT Phase
              </h2>
              <p className="text-gray-400 text-sm mb-4">
                Submit a hashed commitment. This prevents front-running and MEV
                attacks.
              </p>

              <div className="space-y-4">
                <div>
                  <label className="text-gray-400 text-sm">Sender (You)</label>
                  <input
                    type="text"
                    value={address || ""}
                    disabled
                    className="input input-bordered w-full bg-base-300 text-gray-400"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm">
                    Receiver Address
                  </label>
                  <input
                    type="text"
                    value={receiver}
                    onChange={(e) => setReceiver(e.target.value)}
                    placeholder="0x..."
                    disabled={currentStep > 0}
                    className="input input-bordered w-full bg-base-300"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm">Amount (STK)</label>
                  <input
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={currentStep > 0}
                    className="input input-bordered w-full bg-base-300"
                  />
                </div>

                <button
                  onClick={handleCommit}
                  disabled={isCommitting || currentStep > 0 || !receiver}
                  className="btn btn-primary w-full"
                >
                  {isCommitting ? (
                    <span className="loading loading-spinner"></span>
                  ) : currentStep > 0 ? (
                    "✓ Committed"
                  ) : (
                    "Submit Commit"
                  )}
                </button>
              </div>
            </div>

            {/* REVEAL Card */}
            <div className="card-gradient rounded-xl p-6">
              <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                <span
                  className={`step-check ${
                    currentStep >= 2
                      ? "step-complete"
                      : currentStep === 1
                      ? "step-active"
                      : "step-pending"
                  }`}
                >
                  2
                </span>
                REVEAL Phase
              </h2>
              <p className="text-gray-400 text-sm mb-4">
                Reveal your trade details. Must match the commit hash.
              </p>

              <div className="space-y-4">
                <div>
                  <label className="text-gray-400 text-sm">Trade ID</label>
                  <input
                    type="text"
                    value={tradeId || "Waiting for commit..."}
                    disabled
                    className="input input-bordered w-full bg-base-300 text-gray-400 text-xs"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm">
                    Secret (Auto-generated)
                  </label>
                  <input
                    type="text"
                    value={
                      secret
                        ? `${secret.slice(0, 20)}...`
                        : "Generated on commit"
                    }
                    disabled
                    className="input input-bordered w-full bg-base-300 text-gray-400 text-xs"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm">Trade State</label>
                  <div className="bg-base-300 rounded-lg p-3">
                    <span
                      className={`badge ${
                        tradeData
                          ? (tradeData as any).state === 5
                            ? "badge-success"
                            : (tradeData as any).state > 0
                            ? "badge-info"
                            : "badge-ghost"
                          : "badge-ghost"
                      }`}
                    >
                      {tradeData
                        ? STATE_NAMES[(tradeData as any).state]
                        : "NO TRADE"}
                    </span>
                  </div>
                </div>

                <button
                  onClick={handleReveal}
                  disabled={isRevealing || currentStep !== 1 || !tradeId}
                  className="btn btn-secondary w-full"
                >
                  {isRevealing ? (
                    <span className="loading loading-spinner"></span>
                  ) : currentStep > 1 ? (
                    "✓ Revealed"
                  ) : currentStep < 1 ? (
                    "Waiting for Commit..."
                  ) : (
                    "Submit Reveal"
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Status Steps */}
          <div className="mt-8 bg-base-200 rounded-lg p-6">
            <h3 className="text-lg font-bold mb-4">Settlement Pipeline</h3>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {[
                { step: 0, label: "COMMIT", desc: "Hash submitted" },
                { step: 1, label: "REVEAL", desc: "Details revealed" },
                { step: 2, label: "VALIDATE", desc: "Oracle check" },
                { step: 3, label: "SETTLE", desc: "Tokens transferred" },
                { step: 4, label: "FINALIZE", desc: "Permanently settled" },
                { step: 5, label: "COMPLETE", desc: "Trade finished" },
              ].map((item) => (
                <div
                  key={item.step}
                  className={`p-4 rounded-lg text-center ${
                    currentStep > item.step ||
                    (currentStep === 5 && item.step === 5)
                      ? "bg-green-900/30 border border-green-500/30"
                      : currentStep === item.step
                      ? "bg-blue-900/30 border border-blue-500/30 animate-pulse"
                      : "bg-base-300"
                  }`}
                >
                  <div className="text-2xl mb-1">
                    {currentStep > item.step ||
                    (currentStep === 5 && item.step === 5)
                      ? "✅"
                      : currentStep === item.step
                      ? "⏳"
                      : "⬜"}
                  </div>
                  <div className="font-bold text-sm">{item.label}</div>
                  <div className="text-xs text-gray-500">{item.desc}</div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-4">
              {/* Finalize button */}
              <button
                onClick={handleFinalize}
                disabled={
                  isFinalizing ||
                  !tradeId ||
                  !tradeData ||
                  Number((tradeData as any).state) !== 4 || // must be SETTLED
                  !canFinalize // finality window must be satisfied
                }
                className="btn btn-accent btn-sm"
              >
                {isFinalizing
                  ? "Finalizing..."
                  : canFinalize
                  ? "Finalize Trade"
                  : "Waiting for finality window..."}
              </button>

              {/* Dispute button */}
              <button
                onClick={handleDispute}
                disabled={
                  isDisputing ||
                  !tradeId ||
                  !tradeData ||
                  Number((tradeData as any).state) !== 4 // only from SETTLED
                }
                className="btn btn-error btn-sm"
              >
                {isDisputing ? "Raising Dispute..." : "Raise Dispute (demo)"}
              </button>
            </div>
          </div>

          {/* Logs */}
          <div className="mt-8 bg-base-200 rounded-lg p-6">
            <h3 className="text-lg font-bold mb-4">Transaction Log</h3>
            <div className="bg-black/50 rounded-lg p-4 h-48 overflow-y-auto font-mono text-sm">
              {logs.length === 0 ? (
                <p className="text-gray-500">Waiting for transactions...</p>
              ) : (
                logs.map((log, i) => (
                  <div key={i} className="text-green-400">
                    {log}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Invariants Display */}
          <div className="mt-8 bg-base-200 rounded-lg p-6">
            <h3 className="text-lg font-bold mb-4">
              🛡️ Core Invariants (Enforced)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              <div className="bg-base-300 p-3 rounded">
                <div className="text-green-400 font-bold">
                  INV-1: No Double Settlement
                </div>
                <div className="text-gray-400">
                  Trade can only settle once (state machine)
                </div>
              </div>
              <div className="bg-base-300 p-3 rounded">
                <div className="text-green-400 font-bold">
                  INV-2: Balance Conservation
                </div>
                <div className="text-gray-400">
                  SafeERC20 ensures no token loss
                </div>
              </div>
              <div className="bg-base-300 p-3 rounded">
                <div className="text-green-400 font-bold">
                  INV-3: Commit Before Reveal
                </div>
                <div className="text-gray-400">Hash verification required</div>
              </div>
              <div className="bg-base-300 p-3 rounded">
                <div className="text-green-400 font-bold">
                  INV-4: Finality Irreversible
                </div>
                <div className="text-gray-400">
                  Finalized state cannot change
                </div>
              </div>
              <div className="bg-base-300 p-3 rounded">
                <div className="text-green-400 font-bold">
                  INV-5: Oracle Bounds
                </div>
                <div className="text-gray-400">
                  Median price within 30% threshold
                </div>
              </div>
            </div>
          </div>

          {/* Trade History */}
          <div className="mt-8 bg-base-200 rounded-lg p-6">
            <h3 className="text-lg font-bold mb-4">Your Trade History</h3>

            {tradeHistory.length === 0 ? (
              <p className="text-sm text-gray-500">
                No trades found for this wallet on this network.
              </p>
            ) : (
              <div className="space-y-3">
                {tradeHistory.map((t) => {
                  const isSender =
                    address && t.sender.toLowerCase() === address.toLowerCase();
                  const short = (a: string) =>
                    `${a.slice(0, 6)}...${a.slice(-4)}`;

                  return (
                    <div
                      key={t.id}
                      className="bg-base-300 rounded-lg p-3 flex items-center justify-between text-sm"
                    >
                      <div>
                        <div className="font-mono text-xs text-gray-400">
                          {t.id.slice(0, 10)}...{t.id.slice(-6)}
                        </div>
                        <div className="text-gray-300">
                          {isSender ? (
                            <>
                              Sent{" "}
                              <span className="font-semibold">
                                {formatEther(t.amount)} STK
                              </span>{" "}
                              to {short(t.receiver)}
                            </>
                          ) : (
                            <>
                              Received{" "}
                              <span className="font-semibold">
                                {formatEther(t.amount)} STK
                              </span>{" "}
                              from {short(t.sender)}
                            </>
                          )}
                        </div>
                      </div>

                      <span className="badge badge-sm">
                        {STATE_NAMES[t.state] ?? "UNKNOWN"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
