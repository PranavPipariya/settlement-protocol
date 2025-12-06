import { defineChain } from "viem";
import { hardhat, sepolia, arbitrumSepolia, baseSepolia } from "viem/chains";

export type ScaffoldConfig = {
  targetNetworks: readonly any[];
  pollingInterval: number;
  alchemyApiKey: string;
  walletConnectProjectId: string;
  onlyLocalBurnerWallet: boolean;
};

const scaffoldConfig = {
  // Networks the app supports
  targetNetworks: [hardhat, sepolia, arbitrumSepolia, baseSepolia],
  
  // Polling interval for blockchain data
  pollingInterval: 30000,
  
  // Alchemy API key
  alchemyApiKey: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY || "oKxs-03sij-U_N0iOlrSsZFr29-IqbuF",
  
  // WalletConnect project ID
  walletConnectProjectId: process.env.NEXT_PUBLIC_WALLET_CONNECT_PROJECT_ID || "3a8170812b534d0ff9d794f19a901d64",
  
  // Burner wallet only on localhost
  onlyLocalBurnerWallet: true,
} as const satisfies ScaffoldConfig;

export default scaffoldConfig;
