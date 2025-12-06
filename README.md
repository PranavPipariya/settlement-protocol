# Adversarial-Resilient Settlement Protocol

An on-chain settlement protocol designed to handle trades/rights transfers under adversarial conditions, specifically targeting oracle manipulation resistance, MEV protection, and partial finality guarantees.

## 🎯 Problem Statement

Design and implement an adversarial-resilient settlement protocol that processes trades on-chain under the following constraints:

### Required System Behaviors
1. **Fair Ordering** - Settlement cannot depend on validator ordering
2. **Invariant Enforcement** - Define and prove 3-5 core invariants
3. **Partial Finality Logic** - Settlement occurs across multiple blocks
4. **Oracle Manipulation Resistance** - Dispute and correction mechanic
5. **Attack Model Clarity** - Define adversary capabilities and defend them

### Adversarial Oracle Condition
The protocol assumes external data feeds (oracles) may behave adversarially:
- Report values incorrect by up to 30%
- Provide outdated data
- Miss updates entirely
- Provide conflicting values

---

## 🏗 Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                     SETTLEMENT PROTOCOL                              │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌─────────┐    ┌─────────┐    ┌──────────┐    ┌────────┐          │
│  │ COMMIT  │───▶│ REVEAL  │───▶│ VALIDATE │───▶│ SETTLE │          │
│  └─────────┘    └─────────┘    └──────────┘    └────────┘          │
│       │              │               │               │              │
│       ▼              ▼               ▼               ▼              │
│  Fair Order     Hash Check      Multi-Oracle    Token Transfer      │
│  (Counter)      Verification     Median         (SafeERC20)         │
│                                                       │              │
│                                    ┌─────────────────┼──────────┐   │
│                                    │                 ▼          │   │
│                                    │  ┌──────────────────────┐  │   │
│                                    │  │     DISPUTE WINDOW   │  │   │
│                                    │  └──────────────────────┘  │   │
│                                    │           │                │   │
│                                    ▼           ▼                │   │
│                              ┌──────────┐ ┌─────────┐           │   │
│                              │ FINALIZE │ │ DISPUTE │           │   │
│                              └──────────┘ └─────────┘           │   │
│                                    │           │                │   │
│                                    ▼           ▼                │   │
│                              [IRREVERSIBLE]  [RESOLVED]         │   │
│                                                                  │   │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 🛡 Core Invariants

### INV-1: No Double Settlement
**Definition**: A trade can only be settled exactly once.
**Enforcement**: State machine transitions - once `SETTLED`, cannot re-enter settle function.
**Proof**: Solidity modifier `inState(tradeId, TradeState.VALIDATED)` ensures only validated trades can settle.

### INV-2: Balance Conservation
**Definition**: Total token supply remains constant through any settlement.
**Enforcement**: SafeERC20 transfers with exact amount checks.
**Proof**: `safeTransferFrom` either completes fully or reverts entirely.

### INV-3: Commit Before Reveal
**Definition**: A reveal is only valid if a matching commit exists.
**Enforcement**: Keccak256 hash verification between commit and reveal.
**Proof**: `commitHash == keccak256(sender, receiver, token, amount, secret)`

### INV-4: Finality is Irreversible
**Definition**: Once finalized, a trade's state cannot change.
**Enforcement**: No state transitions possible from `FINALIZED` state.
**Proof**: All functions check current state and reject if finalized.

### INV-5: Oracle Bounds
**Definition**: Settlement price must be within acceptable deviation threshold.
**Enforcement**: Multi-oracle median calculation with 30% deviation check.
**Proof**: Dispute mechanism allows correction if oracles were manipulated.

---

## ⚔️ Attack Model

### Adversary Capabilities
| Threat | Capability | Defense |
|--------|------------|---------|
| MEV/Frontrunning | Reorder transactions in block | Commit-reveal scheme |
| Oracle Manipulation | Report ±30% incorrect prices | Multi-oracle median |
| Stale Data | Provide outdated prices | Timestamp checks (1hr threshold) |
| Missing Updates | Oracle fails to respond | Minimum oracle requirement |
| Conflicting Values | Oracles disagree | Median calculation |
| Timing Attacks | Exploit block timing | Block-based delays |
| Replay Attacks | Reuse old transactions | Unique trade IDs with nonces |

### Defense Mechanisms

#### 1. Commit-Reveal Scheme (Fair Ordering)
```solidity
// Phase 1: Commit hash (details hidden)
function commit(bytes32 commitHash) external {
    globalCommitCounter++;  // MEV-resistant ordering
    commitOrder[tradeId] = globalCommitCounter;
}

// Phase 2: Reveal (must match commit)
function reveal(..., bytes32 secret) external {
    require(commitHash == keccak256(..., secret));
}
```

#### 2. Multi-Oracle Median (Oracle Manipulation)
```solidity
function _getMedianOraclePrice() internal view returns (uint256) {
    // Collect non-stale prices
    // Sort prices
    // Return median (resistant to outliers)
}
```

#### 3. Dispute Mechanism (Correction)
```solidity
function dispute(bytes32 tradeId, string reason, uint256 proposedPrice) external {
    require(deviation > 30%, "Deviation below threshold");
    // Allows correction of manipulated oracles
}
```

---

## 🔄 State Machine

```
State Flow:
NONE → COMMITTED → REVEALED → VALIDATED → SETTLED → FINALIZED
                                    ↓
                               DISPUTED → RESOLVED
```

### State Transitions
| From | To | Trigger | Validation |
|------|-----|---------|------------|
| NONE | COMMITTED | commit() | Valid hash |
| COMMITTED | REVEALED | reveal() | Hash match, sender match |
| REVEALED | VALIDATED | validate() | Min 2 oracles |
| VALIDATED | SETTLED | settle() | Token approval |
| SETTLED | FINALIZED | finalize() | Dispute window passed |
| SETTLED | DISPUTED | dispute() | Within window, >30% deviation |
| DISPUTED | RESOLVED | resolveDispute() | Owner decision |

### Timing Parameters
- **Reveal Window**: 100 blocks
- **Dispute Window**: 50 blocks
- **Finality Delay**: 10 blocks

---

## 📁 Project Structure

```
settlement-protocol/
├── packages/
│   ├── hardhat/
│   │   ├── contracts/
│   │   │   ├── SettlementProtocol.sol  # Main protocol
│   │   │   ├── MockToken.sol           # Test ERC20
│   │   │   └── MockOracle.sol          # Adversarial oracle
│   │   ├── deploy/
│   │   │   └── 00_deploy_contracts.ts
│   │   ├── test/
│   │   │   └── SettlementProtocol.test.ts
│   │   └── hardhat.config.ts
│   └── nextjs/
│       ├── app/
│       │   ├── page.tsx                # Main UI
│       │   ├── layout.tsx
│       │   └── providers.tsx
│       └── ...
└── package.json
```

---

## 🚀 Quick Start

### Prerequisites
- Node.js >= 18
- Yarn

### Installation
```bash
# Clone and install
git clone <repo>
cd settlement-protocol
yarn install

# Start local chain
yarn chain

# Deploy contracts (new terminal)
yarn deploy

# Start frontend (new terminal)
yarn start
```

### Deploy to Testnet
```bash
# Configure .env with your private key
cp packages/hardhat/.env.example packages/hardhat/.env

# Deploy to Sepolia
yarn deploy --network sepolia

# Deploy to Arbitrum Sepolia
yarn deploy --network arbitrumSepolia

# Deploy to Base Sepolia
yarn deploy --network baseSepolia
```

---

## 🧪 Testing

```bash
# Run all tests
yarn test

# Tests cover:
# - INV-1: No double settlement
# - INV-2: Balance conservation
# - INV-3: Commit before reveal
# - INV-4: Finality irreversible
# - INV-5: Oracle bounds
# - Fair ordering
# - Dispute mechanism
# - Partial finality
```

---

## 🎬 Demo Flow

1. **Connect Wallet** - Connect MetaMask or any Web3 wallet
2. **Get Test Tokens** - Click faucet button to get STK tokens
3. **Approve Protocol** - Approve the protocol to spend tokens
4. **COMMIT** - Enter receiver address and amount, submit commit
5. **REVEAL** - Click reveal to expose trade details
6. **VALIDATE** - Auto-triggered, validates with oracle prices
7. **SETTLE** - Auto-triggered, transfers tokens
8. **FINALIZE** - Auto-triggered after dispute window

The UI shows checkmarks for each completed phase.

---

## 📊 Rubric Alignment

| Category | Points | Implementation |
|----------|--------|----------------|
| **Protocol Architecture** | 30 | Clear state machine, 5 invariants, partial finality, clean boundaries |
| **Adversarial Resilience** | 25 | MEV-aware commit-reveal, multi-oracle median, dispute mechanism |
| **Correctness Under Stress** | 20 | Idempotent settlement, reorg safety with finality delay, timeouts |
| **Implementation Quality** | 15 | Clean Solidity, proper state encoding, no redundant features |
| **Demo Day Presentation** | 10 | 2-card UI showing full cycle with step indicators |

---

## 🔐 Security Considerations

1. **ReentrancyGuard** - Protects against reentrancy attacks
2. **SafeERC20** - Safe token transfers
3. **Ownable** - Admin functions protected
4. **State Machine** - Strict state transitions
5. **Timeouts** - All phases have block-based timeouts
6. **Multi-sig** - For production, add multi-sig for dispute resolution

---

## 📝 License

MIT
