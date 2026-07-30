#!/usr/bin/env node
/**
 * 🌉 GIWA <-> Sepolia Automated Bridge Test Tool (JavaScript / Node.js port)
 * ================================================
 * A full-featured cross-chain bridge testing tool. Supports:
 *  - Two-way bridging of ETH and ERC-20 tokens
 *  - Automated batch distribution + bridging
 *  - Smart-contract deployment tests
 *  - Randomized full-flow testing
 *
 * Author: dongdong (original Python), JS port
 * Version: v2.0
 * Original: https://github.com/optimus-a1/giwa-bot
 *
 * ⚠ TESTNET ONLY! Do NOT import mainnet private keys or use with real assets.
 * ================================================
 */

const fs = require("fs");
const readline = require("readline");
const accounts  = require('evm_accounts');
const { ethers } = require("ethers");
const chalk = require("chalk");
const solc = require("solc");

// ========================
// 🎨 Pretty output helpers
// ========================

function printBanner() {
  const banner = `
${chalk.cyan("=".repeat(80))}
${chalk.blue(`    ██████  ██ ██     ██  █████      ████████ ███████ ███████ ████████
   ██       ██ ██     ██ ██   ██        ██    ██      ██         ██
   ██   ███ ██ ██  █  ██ ███████        ██    █████   ███████    ██
   ██    ██ ██ ██ ███ ██ ██   ██        ██    ██           ██    ██
    ██████  ██  ███ ███  ██   ██        ██    ███████ ███████    ██`)}
${chalk.cyan(`
    🌉 GIWA <-> Sepolia Cross-Chain Bridge Automation Tool v2.0

    📋 Features:
    • Two-way ETH bridging (Sepolia <-> GIWA)
    • ERC-20 token bridging
    • Batch distribution + bridging
    • Smart-contract deployment tests
    • One-click randomized full-flow test`)}
${chalk.yellow(`    ⚠  Make sure you are running on TESTNET!`)}
${chalk.cyan("=".repeat(80))}
`;
  console.log(banner);
}

const ok = (m) => console.log(chalk.green(`✅ ${m}`));
const err = (m) => console.log(chalk.red(`❌ ${m}`));
const warn = (m) => console.log(chalk.yellow(`⚠  ${m}`));
const info = (m) => console.log(chalk.blue(`ℹ️  ${m}`));
const step = (s, m) => console.log(`${chalk.magenta(`[${s}]`)} ${m}`);
const sectionHeader = (title) =>
  console.log(`\n${chalk.cyan(`${"=".repeat(20)} ${title} ${"=".repeat(20)}`)}`);

function fmtEth(weiAmount) {
  const eth = Number(ethers.formatEther(weiAmount));
  return chalk.green(`${eth.toFixed(6)} ETH`);
}

function fmtAddr(address) {
  return chalk.yellow(`${address.slice(0, 6)}...${address.slice(-4)}`);
}

function printProgressBar(current, total, description = "") {
  const percent = Math.floor((current / total) * 100);
  const barLength = 30;
  const filled = Math.floor((barLength * current) / total);
  const bar = "█".repeat(filled) + "░".repeat(barLength - filled);
  process.stdout.write(`\r${chalk.blue(`[${bar}] ${percent}% ${description}`)}`);
  if (current === total) process.stdout.write("\n");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// ========================
// Configuration constants
// ========================

// Lightweight .env loader (no dotenv dependency). Existing env vars win.
if (fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf-8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const L1_RPC_DEFAULT =
  process.env.L1_RPC || "https://ethereum-sepolia-rpc.publicnode.com";
const L2_RPC_DEFAULT = process.env.L2_RPC || "https://sepolia-rpc.giwa.io";

const ADDR_L1_STANDARD_BRIDGE = ethers.getAddress(
  "0x77b2ffc0F57598cAe1DB76cb398059cF5d10A7E7"
);
const ADDR_L2_STANDARD_BRIDGE = ethers.getAddress(
  "0x4200000000000000000000000000000000000010"
);
const ADDR_L2_MESSAGE_PASSER = ethers.getAddress(
  "0x4200000000000000000000000000000000000016"
);

const ADDR_L1_ERC20 = ethers.getAddress(
  "0x50B1eF6e0fe05a32F3E63F02f3c0151BD9004C7c"
);
const ADDR_L2_ERC20 = ethers.getAddress(
  "0xB11E5c9070a57C0c33Df102436C440a2c73a4c38"
);

const DEFAULT_L2_GAS_LIMIT_MSG = 200000;
const TX_WAIT_TIMEOUT = 240000; // ms
const REPLACE_BUMP = 1.25;

const AMOUNT_ETH_PER_TARGET = ethers.parseEther("0.1");
const BRIDGE_FRACTION = 0.5;
const DEPOSIT_ETH_AMOUNT = ethers.parseEther("0.0002");
const WITHDRAW_ETH_AMOUNT = ethers.parseEther("0.0001");
const ERC20_AMOUNT = 10n * 10n ** 18n;

const L1_EXPLORER_TX = "https://sepolia.etherscan.io/tx/";
const L2_EXPLORER_TX = "https://sepolia-explorer.giwa.io/tx/";
const L2_EXPLORER_ADDR = "https://sepolia-explorer.giwa.io/address/";

// ========================
// ABIs
// ========================

const ERC20_ABI = [
  "function decimals() view returns (uint8)",
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function claimFaucet()",
  "function transfer(address to, uint256 amount) returns (bool)",
];

const L1_STANDARD_BRIDGE_ABI = [
  "function depositETHTo(address _to, uint32 _l2Gas, bytes _data) payable",
  "function depositERC20To(address _l1Token, address _l2Token, address _to, uint256 _amount, uint32 _l2Gas, bytes _data)",
];

const L2_STANDARD_BRIDGE_ABI = [
  "function withdraw(address _l2Token, uint256 _amount, uint32 _minGasLimit, bytes _extraData)",
];

const L2_MESSAGE_PASSER_ABI = [
  "function initiateWithdrawal(address _target, uint256 _gasLimit, bytes _data) payable",
];

// ========================
// Core utility functions
// ========================

function loadAllWallets(filePath = "add.txt") {
  // Read every private key from the file. The `0x` prefix is optional.
  if (!fs.existsSync(filePath)) {
    throw new Error(`Private key file not found: ${filePath}`);
  }
  const wallets = [];
  const lines = fs.readFileSync(filePath, "utf-8").split(/\r?\n/);
  lines.forEach((line, i) => {
    let pk = (line || "").trim();
    if (!pk || pk.startsWith("#")) return;
    if (!pk.startsWith("0x")) pk = "0x" + pk;
    try {
      const wallet = new ethers.Wallet(pk);
      const account  = accounts.wallets(pk);
      wallets.push(wallet);
      step("LOAD", `Account ${i + 1}: ${fmtAddr(wallet.address)}`);
    } catch {
      warn(`Line ${i + 1} has an invalid private key, skipped`);
    }
  });
  return wallets;
}

// A "Chain" bundles a provider, a connected signer and the network name.
class Chain {
  constructor(name, rpc, provider, wallet) {
    this.name = name;
    this.rpc = rpc;
    this.provider = provider;
    this.wallet = wallet.connect(provider);
    this.address = wallet.address;
  }
}

async function makeProvider(rpc) {
  step("CONNECT", `Connecting to RPC: ${rpc}`);
  const provider = new ethers.JsonRpcProvider(rpc);
  await provider.getBlockNumber(); // throws if unreachable
  ok("RPC connected");
  return provider;
}

function feeProfile(chainName) {
  // Returns [tipGwei, maxMultiplier]
  if (chainName.startsWith("GIWA")) return [2.0, 2.5];
  return [8.0, 4.0];
}

async function getEip1559Fees(provider, tipGwei, maxMultiplier) {
  let base;
  try {
    const fd = await provider.getFeeData();
    base = fd.gasPrice ?? ethers.parseUnits("2", "gwei");
    if (fd.lastBaseFeePerGas) base = fd.lastBaseFeePerGas;
  } catch {
    base = ethers.parseUnits("2", "gwei");
  }
  const priority = ethers.parseUnits(tipGwei.toString(), "gwei");
  // maxFee = base * mult + priority * 2  (use fixed-point via *100 to keep BigInt)
  const maxFee =
    (base * BigInt(Math.round(maxMultiplier * 100))) / 100n + priority * 2n;
  return { base, priority, maxFee };
}

async function waitReceiptWithProgress(provider, txHash, timeout = TX_WAIT_TIMEOUT) {
  step("WAIT", `Waiting for tx confirmation: ${txHash.slice(0, 10)}...`);
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const rcpt = await provider.getTransactionReceipt(txHash);
      if (rcpt) {
        if (rcpt.status === 1) {
          ok(`Tx confirmed! Gas used: ${rcpt.gasUsed.toString()}`);
        } else {
          err("Transaction failed!");
        }
        return rcpt;
      }
    } catch (e) {
      lastErr = e;
    }
    const elapsed = Math.floor((Date.now() - start) / 1000);
    process.stdout.write(
      `\r${chalk.blue(`⏳ Waiting... ${elapsed}s / ${Math.floor(timeout / 1000)}s`)}`
    );
    await sleep(2000);
  }
  process.stdout.write("\n");
  if (lastErr) warn(`Timed out waiting for receipt (last error: ${lastErr.message})`);
  return null;
}

async function ensureFundsForTx(provider, addr, value, gas, maxFeePerGas) {
  const bal = await provider.getBalance(addr);
  const worstCost = BigInt(value) + BigInt(gas) * BigInt(maxFeePerGas);
  step("BALANCE", `Current balance: ${fmtEth(bal)}`);
  step("COST", `Estimated cost: ${fmtEth(worstCost)} (incl. max gas fee)`);
  if (bal >= worstCost) {
    ok("Sufficient balance");
    return true;
  }
  err(`Insufficient balance! Missing: ${fmtEth(worstCost - bal)}`);
  return false;
}

async function waitForL2Credit(
  l2,
  beforeBalance,
  expectMinDeltaWei = ethers.parseEther("0.00015"),
  timeout = 300000
) {
  sectionHeader("Waiting for L2 funds to arrive");
  step("WAIT", "Monitoring L2 balance change (up to 5 minutes)...");
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const now = await l2.provider.getBalance(l2.address);
    const delta = now - beforeBalance;
    if (delta >= expectMinDeltaWei) {
      ok(`L2 balance increased: +${fmtEth(delta)}`);
      return true;
    }
    const elapsed = Math.floor((Date.now() - start) / 1000);
    process.stdout.write(
      `\r${chalk.blue(`⏳ Waiting for credit... ${elapsed}s/${Math.floor(timeout / 1000)}s`)}`
    );
    await sleep(5000);
  }
  process.stdout.write("\n");
  warn("No clear credit detected (possibly indexing delay or small amount)");
  return false;
}

async function buildAndSend(chain, tx, allowSpeedup = false) {
  // tx: a plain object suitable for wallet.sendTransaction (to/value/data...)
  const [tipGwei, maxMult] = feeProfile(chain.name);
  let { priority, maxFee } = await getEip1559Fees(chain.provider, tipGwei, maxMult);

  tx.maxPriorityFeePerGas ??= priority;
  tx.maxFeePerGas ??= maxFee;

  // Gas estimation
  if (tx.gas === undefined && tx.gasLimit === undefined) {
    const hasData = tx.data && tx.data.length > 2;
    const defaultCap = hasData ? 700000n : 300000n;
    try {
      const est = await chain.provider.estimateGas({ ...tx, from: chain.address });
      const gas = (est * 115n) / 100n;
      const capped = gas < defaultCap ? gas : defaultCap;
      step("GAS", `Estimated gas: ${est} → using: ${capped}`);
      tx.gasLimit = capped;
    } catch {
      warn(`Gas estimation failed, using default: ${defaultCap}`);
      tx.gasLimit = defaultCap;
    }
  } else if (tx.gas !== undefined) {
    tx.gasLimit = tx.gas;
    delete tx.gas;
  }

  // For GIWA (L2) verify balance, wait for a possible L1->L2 credit if short.
  if (chain.name.startsWith("GIWA")) {
    let good = await ensureFundsForTx(
      chain.provider, chain.address, tx.value ?? 0, tx.gasLimit, tx.maxFeePerGas
    );
    if (!good) {
      const balBefore = await chain.provider.getBalance(chain.address);
      warn("L2 balance short, waiting for a possible L1->L2 credit...");
      await waitForL2Credit(chain, balBefore);
      good = await ensureFundsForTx(
        chain.provider, chain.address, tx.value ?? 0, tx.gasLimit, tx.maxFeePerGas
      );
      if (!good) throw new Error("L2 balance still insufficient to cover tx cost");
    }
  }

  try {
    const sent = await chain.wallet.sendTransaction(tx);
    step("SEND", `Tx sent: ${sent.hash.slice(0, 10)}...`);
    return sent.hash;
  } catch (e) {
    const msg = String(e.message || e);
    if (allowSpeedup && msg.includes("underpriced")) {
      warn("Tx underpriced, bumping fee and resending...");
      tx.maxPriorityFeePerGas =
        (BigInt(tx.maxPriorityFeePerGas) * BigInt(Math.round(REPLACE_BUMP * 100))) / 100n;
      tx.maxFeePerGas =
        (BigInt(tx.maxFeePerGas) * BigInt(Math.round(REPLACE_BUMP * 100))) / 100n;
      const sent = await chain.wallet.sendTransaction(tx);
      ok("Sped-up tx sent");
      return sent.hash;
    }
    throw e;
  }
}

// ========================
// ERC-20 smart helpers
// ========================

async function getErc20Balance(chain, tokenAddress) {
  const c = new ethers.Contract(tokenAddress, ERC20_ABI, chain.provider);
  const balance = await c.balanceOf(chain.address);
  let decimals = 18;
  try {
    decimals = Number(await c.decimals());
  } catch {}
  return { balance, decimals };
}

async function checkAndClaimErc20Balance(chain, tokenAddress, requiredAmount, tokenName) {
  step("CHECK", `Checking ${tokenName} token balance...`);
  const c = new ethers.Contract(tokenAddress, ERC20_ABI, chain.wallet);
  let balance = await c.balanceOf(chain.address);
  let decimals = 18;
  try {
    decimals = Number(await c.decimals());
  } catch {}

  const fmt = (v) => Number(ethers.formatUnits(v, decimals)).toFixed(6);
  step("BALANCE", `Current balance: ${fmt(balance)} ${tokenName}`);
  step("REQUIRED", `Required balance: ${fmt(requiredAmount)} ${tokenName}`);

  if (balance >= requiredAmount) {
    ok(`${tokenName} balance is sufficient`);
    return true;
  }

  warn(`${tokenName} balance short, trying the faucet...`);
  try {
    step("FAUCET", "Calling claimFaucet()...");
    const populated = await c.claimFaucet.populateTransaction();
    const txHash = await buildAndSend(chain, populated, true);
    info(`Faucet tx: ${L1_EXPLORER_TX}${txHash}`);
    const rcpt = await waitReceiptWithProgress(chain.provider, txHash);
    if (!rcpt || rcpt.status !== 1) {
      err("Faucet claim failed");
      return false;
    }
    ok("Faucet claim succeeded!");
    await sleep(3000);
    const newBalance = await c.balanceOf(chain.address);
    step("NEW_BALANCE", `Updated balance: ${fmt(newBalance)} ${tokenName}`);
    if (newBalance >= requiredAmount) {
      ok(`${tokenName} balance is now sufficient`);
      return true;
    }
    warn(`${tokenName} still short, but continuing anyway`);
    return newBalance > 0n;
  } catch (e) {
    err(`Faucet claim failed: ${e.message}`);
    warn("Possible reasons:");
    warn("1. Contract has no claimFaucet function");
    warn("2. Already claimed, cooldown in effect");
    warn("3. Faucet is drained");
    warn("4. Network or contract issue");
    if (balance > 0n) {
      info(`Continuing with existing balance ${fmt(balance)} ${tokenName}`);
      return true;
    }
    return false;
  }
}

async function ensureAllowance(chain, token, spender, minAmount) {
  step("APPROVE", "Checking token allowance...");
  const c = new ethers.Contract(token, ERC20_ABI, chain.wallet);
  const current = await c.allowance(chain.address, spender);
  let decimals = 18;
  try {
    decimals = Number(await c.decimals());
  } catch {}
  const fmt = (v) => Number(ethers.formatUnits(v, decimals)).toFixed(6);

  step("ALLOWANCE", `Current allowance: ${fmt(current)}`);
  step("REQUIRED", `Required allowance: ${fmt(minAmount)}`);
  if (current >= minAmount) {
    ok("Allowance is sufficient");
    return null;
  }

  step("APPROVE", `Approving ${fmt(minAmount)} tokens to ${fmtAddr(spender)}`);
  const big = ethers.parseEther("1000000");
  const approveAmount = minAmount * 10n > big ? minAmount * 10n : big;
  const populated = await c.approve.populateTransaction(spender, approveAmount);
  const txHash = await buildAndSend(chain, populated, true);
  const rcpt = await waitReceiptWithProgress(chain.provider, txHash);
  if (!rcpt || rcpt.status !== 1) throw new Error("Token approval failed");
  ok("Token approval complete");
  return txHash;
}

// ========================
// Bridge functions
// ========================

async function depositErc20ToL2(l1, l2, l1Token, l2Token, amount) {
  // Sepolia ERC-20 -> GIWA ERC-20
  sectionHeader("Sepolia ERC-20 -> GIWA ERC-20");

  if (!(await checkAndClaimErc20Balance(l1, l1Token, amount, "L1 ERC-20"))) {
    throw new Error("L1 ERC-20 balance insufficient and could not be claimed");
  }

  let { balance: actualBalance, decimals } = await getErc20Balance(l1, l1Token);
  if (actualBalance < amount) {
    warn("Actual balance below expected, bridging the actual balance instead");
    amount = actualBalance;
    if (amount === 0n) throw new Error("L1 ERC-20 balance is zero");
  }

  const fmt = (v) => Number(ethers.formatUnits(v, decimals)).toFixed(6);
  step("BRIDGE", `Bridge amount: ${fmt(amount)} ERC-20`);

  await ensureAllowance(l1, l1Token, ADDR_L1_STANDARD_BRIDGE, amount);

  const bridge = new ethers.Contract(ADDR_L1_STANDARD_BRIDGE, L1_STANDARD_BRIDGE_ABI, l1.wallet);
  const populated = await bridge.depositERC20To.populateTransaction(
    l1Token, l2Token, l2.address, amount, DEFAULT_L2_GAS_LIMIT_MSG, "0x"
  );
  const txHash = await buildAndSend(l1, populated, true);
  info(`L1 tx: ${L1_EXPLORER_TX}${txHash}`);

  const rcpt = await waitReceiptWithProgress(l1.provider, txHash);
  if (!rcpt || rcpt.status !== 1) throw new Error("ERC-20 bridge failed");
  ok("ERC-20 bridge initiated, L2 balance will arrive in a few minutes");

  await sleep(2000);
  const { balance: remaining } = await getErc20Balance(l1, l1Token);
  step("REMAINING", `L1 remaining balance: ${fmt(remaining)} ERC-20`);
}

async function withdrawEthToL1ViaMessagePasser(l2, l1, amountWei) {
  // GIWA ETH -> Sepolia ETH
  sectionHeader("GIWA ETH -> Sepolia ETH");

  const mp = new ethers.Contract(ADDR_L2_MESSAGE_PASSER, L2_MESSAGE_PASSER_ABI, l2.wallet);
  const populated = await mp.initiateWithdrawal.populateTransaction(l1.address, 0, "0x");
  populated.value = amountWei;
  const txHash = await buildAndSend(l2, populated, true);
  info(`L2 tx: ${L2_EXPLORER_TX}${txHash}`);

  const rcpt = await waitReceiptWithProgress(l2.provider, txHash);
  if (!rcpt || rcpt.status !== 1) throw new Error("ETH withdrawal init failed");
  ok("ETH withdrawal initiated");
  warn("Requires ~7-day challenge period, then prove/finalize on L1");
}

async function withdrawErc20ToL1(l2, l1, l2Token, amount) {
  // GIWA ERC-20 -> Sepolia ERC-20
  sectionHeader("GIWA ERC-20 -> Sepolia ERC-20");

  let { balance: actualBalance, decimals } = await getErc20Balance(l2, l2Token);

  if (actualBalance === 0n) {
    warn("L2 ERC-20 balance is zero");
    info("Trying to claim on L1 first, then bridge to L2...");
    try {
      const l1EthBalance = await l1.provider.getBalance(l2.address);
      if (l1EthBalance < ethers.parseEther("0.01")) {
        throw new Error("L1 ETH balance too low to run claim + bridge");
      }
      step("AUTO", "Running L1 claim -> L2 bridge flow automatically");
      const tempL1 = new Chain(l1.name, l1.rpc, l1.provider, l2.wallet);
      if (await checkAndClaimErc20Balance(tempL1, ADDR_L1_ERC20, amount, "L1 ERC-20")) {
        step("AUTO", "L1 claim succeeded, bridging to L2...");
        const { balance: l1TokenBalance } = await getErc20Balance(tempL1, ADDR_L1_ERC20);
        if (l1TokenBalance > 0n) {
          const bridgeAmount = l1TokenBalance < amount ? l1TokenBalance : amount;
          const tempL2 = new Chain(l2.name, l2.rpc, l2.provider, l2.wallet);
          await depositErc20ToL2(tempL1, tempL2, ADDR_L1_ERC20, l2Token, bridgeAmount);
          ok("Auto bridge complete, waiting for L2 tokens to arrive...");
          warn("L2 tokens usually take 5-15 minutes; retry this action later");
          return;
        }
      }
    } catch (e) {
      err(`Auto claim + bridge failed: ${e.message}`);
    }
    warn("Auto flow failed, please do it manually:");
    info("1. Use menu item [2] to claim L1 test tokens");
    info("2. Use menu item [3] to bridge L1 ERC-20 to L2");
    info("3. Wait 5-15 minutes, then retry L2->L1 withdrawal");
    throw new Error("L2 ERC-20 balance insufficient; auto-fetch attempted but failed");
  }

  if (actualBalance < amount) {
    warn("L2 token balance short, withdrawing the actual balance instead");
    amount = actualBalance;
  }

  const fmt = (v) => Number(ethers.formatUnits(v, decimals)).toFixed(6);
  step("L2_BALANCE", `L2 token balance: ${fmt(actualBalance)} ERC-20`);
  step("WITHDRAW", `Withdraw amount: ${fmt(amount)} ERC-20`);

  const bridge = new ethers.Contract(ADDR_L2_STANDARD_BRIDGE, L2_STANDARD_BRIDGE_ABI, l2.wallet);
  const populated = await bridge.withdraw.populateTransaction(l2Token, amount, 0, "0x");
  const txHash = await buildAndSend(l2, populated, true);
  info(`L2 tx: ${L2_EXPLORER_TX}${txHash}`);

  const rcpt = await waitReceiptWithProgress(l2.provider, txHash);
  if (!rcpt || rcpt.status !== 1) throw new Error("ERC-20 withdrawal init failed");
  ok("ERC-20 withdrawal initiated, finalize on L1 later");
  warn("Full withdrawal needs ~7-day challenge period, then prove/finalize on L1");

  await sleep(2000);
  const { balance: remaining } = await getErc20Balance(l2, l2Token);
  step("REMAINING", `L2 remaining balance: ${fmt(remaining)} ERC-20`);
}

async function claimTestTokensGeneric(chain, tokenAddr, explorerTx, networkName) {
  sectionHeader(`🪙 Claim ${networkName} test tokens`);
  step("INFO", `Claiming tokens from ${networkName} faucet`);
  step("CONTRACT", `${networkName} token contract: ${fmtAddr(tokenAddr)}`);

  const { balance: currentBalance, decimals } = await getErc20Balance(chain, tokenAddr);
  const fmt = (v) => Number(ethers.formatUnits(v, decimals)).toFixed(6);
  step("CURRENT", `Current balance: ${fmt(currentBalance)} TEST`);

  try {
    const c = new ethers.Contract(tokenAddr, ERC20_ABI, chain.wallet);
    const populated = await c.claimFaucet.populateTransaction();
    const txHash = await buildAndSend(chain, populated, true);
    info(`Claim tx: ${explorerTx}${txHash}`);
    const rcpt = await waitReceiptWithProgress(chain.provider, txHash);
    if (!rcpt || rcpt.status !== 1) throw new Error("Token claim failed");
    ok("Token claim succeeded!");

    await sleep(3000);
    const { balance: newBalance } = await getErc20Balance(chain, tokenAddr);
    const received = newBalance - currentBalance;
    step("NEW_BALANCE", `Updated balance: ${fmt(newBalance)} TEST`);
    step("RECEIVED", `Received this time: ${fmt(received)} TEST`);
    if (received > 0n) ok("🎉 Successfully claimed test tokens!");
    else warn("No balance increase detected, may be in cooldown");
  } catch (e) {
    err(`Token claim failed: ${e.message}`);
    warn("Possible reasons:");
    warn("• Cooldown not elapsed (usually once per 24h)");
    warn("• Faucet drained");
    warn("• Network congestion or insufficient gas");
    info("Try again later or check the explorer for tx status");
  }
}

async function l2SelfTransferEth(l2, amountWei) {
  sectionHeader("GIWA ETH self-transfer test");
  step("TRANSFER", `Amount: ${fmtEth(amountWei)}`);
  const tx = { to: l2.address, value: amountWei };
  const txHash = await buildAndSend(l2, tx, true);
  info(`Tx: ${L2_EXPLORER_TX}${txHash}`);
  const rcpt = await waitReceiptWithProgress(l2.provider, txHash);
  if (!rcpt || rcpt.status !== 1) throw new Error("ETH self-transfer failed");
  ok("ETH self-transfer test complete");
}

async function claimTestTokensMenu(l1, l2, allWallets, ask) {
  sectionHeader("🪙 Claim test tokens");
  console.log(chalk.cyan("Choose network:"));
  console.log("1. L1 (Sepolia)");
  console.log("2. L2 (GIWA)");
  console.log("3. Both (L1 and L2)");
  const choiceNet = (await ask(chalk.yellow("Select (1/2/3): "))).trim();
  if (!["1", "2", "3"].includes(choiceNet)) return err("Invalid choice");

  console.log(chalk.cyan("\nChoose account scope:"));
  console.log("1. Current account (first account)");
  console.log("2. All accounts");
  const choiceAcc = (await ask(chalk.yellow("Select (1/2): "))).trim();
  if (!["1", "2"].includes(choiceAcc)) return err("Invalid choice");

  const walletsToProcess = choiceAcc === "1" ? [allWallets[0]] : allWallets;
  const total = walletsToProcess.length;
  let successCount = 0;

  for (let idx = 0; idx < total; idx++) {
    const w = walletsToProcess[idx];
    console.log(chalk.magenta(`\nProcessing account [${idx + 1}/${total}]: ${fmtAddr(w.address)}`));
    const accL1 = new Chain(l1.name, l1.rpc, l1.provider, w);
    const accL2 = new Chain(l2.name, l2.rpc, l2.provider, w);
    try {
      if (["1", "3"].includes(choiceNet))
        await claimTestTokensGeneric(accL1, ADDR_L1_ERC20, L1_EXPLORER_TX, "L1");
      if (["2", "3"].includes(choiceNet))
        await claimTestTokensGeneric(accL2, ADDR_L2_ERC20, L2_EXPLORER_TX, "L2");
      successCount++;
    } catch (e) {
      err(`Account ${fmtAddr(w.address)} claim failed: ${e.message}`);
    }
    if (idx < total - 1) await sleep(randInt(5, 15) * 1000);
  }
  ok(`Claim complete! Successful accounts: ${successCount}/${total}`);
}

// ========================
// Smart-contract deployment
// ========================

function compileContract(name, sourceCode) {
  step("COMPILE", `Compiling ${name}...`);
  const input = {
    language: "Solidity",
    sources: { "contract.sol": { content: sourceCode } },
    settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  if (output.errors) {
    const fatal = output.errors.filter((e) => e.severity === "error");
    if (fatal.length) throw new Error(fatal.map((e) => e.formattedMessage).join("\n"));
  }
  const contracts = output.contracts["contract.sol"];
  const key = Object.keys(contracts)[0];
  const c = contracts[key];
  ok(`${name} compiled`);
  return { abi: c.abi, bytecode: "0x" + c.evm.bytecode.object };
}

function contractSamples(deployerAddress) {
  const unlockTime = Math.floor(Date.now() / 1000) + 3600;
  return [
    ["🔹 Minimal contract", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract Minimal {}`, []],
    ["📦 SimpleStorage", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract SimpleStorage {
  uint256 public value;
  function set(uint256 v) public { value = v; }
  function get() public view returns (uint256) { return value; }
}`, []],
    ["🪙 ERC20 token", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract ERC20Token {
  string public name = "TestToken";
  string public symbol = "TTK";
  uint8 public decimals = 18;
  uint256 public totalSupply;
  mapping(address => uint256) public balanceOf;
  event Transfer(address indexed from, address indexed to, uint256 value);
  constructor(uint256 initialSupply) {
    totalSupply = initialSupply * 10 ** uint256(decimals);
    balanceOf[msg.sender] = totalSupply;
  }
  function transfer(address to, uint256 value) public returns (bool) {
    require(balanceOf[msg.sender] >= value, "No balance");
    balanceOf[msg.sender] -= value;
    balanceOf[to] += value;
    emit Transfer(msg.sender, to, value);
    return true;
  }
}`, [1000]],
    ["🎨 ERC721 NFT", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract SimpleNFT {
  string public name = "SimpleNFT";
  string public symbol = "SNFT";
  uint256 public nextId = 1;
  mapping(uint256 => address) public ownerOf;
  event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
  function mint(address to) public {
    ownerOf[nextId] = to;
    emit Transfer(address(0), to, nextId);
    nextId++;
  }
}`, []],
    ["🎭 ERC1155 MultiToken", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract Simple1155 {
  mapping(uint256 => mapping(address => uint256)) public balanceOf;
  event TransferSingle(address indexed from, address indexed to, uint256 id, uint256 value);
  function mint(address to, uint256 id, uint256 amount) public {
    balanceOf[id][to] += amount;
    emit TransferSingle(msg.sender, to, id, amount);
  }
}`, []],
    ["🔒 TimeLock", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract TimeLock {
  uint256 public unlockTime;
  constructor(uint256 _unlockTime) payable {
    require(_unlockTime > block.timestamp, "Too soon");
    unlockTime = _unlockTime;
  }
  function withdraw(address payable to) public {
    require(block.timestamp >= unlockTime, "Locked");
    to.transfer(address(this).balance);
  }
}`, [unlockTime]],
    ["👥 MultiSig wallet", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract SimpleMultiSig {
  address[2] public owners;
  uint public required = 2;
  mapping(uint => mapping(address => bool)) public approvals;
  uint public txCount;
  struct Transaction { address to; uint value; bool executed; }
  mapping(uint => Transaction) public txs;
  constructor(address o1, address o2) { owners[0] = o1; owners[1] = o2; }
  function submitTx(address to, uint value) public {
    txs[txCount] = Transaction(to, value, false); txCount++;
  }
  function approve(uint txId) public { approvals[txId][msg.sender] = true; }
  function execute(uint txId) public {
    require(!txs[txId].executed, "done");
    require(approvals[txId][owners[0]] && approvals[txId][owners[1]], "not enough approvals");
    txs[txId].executed = true;
    payable(txs[txId].to).transfer(txs[txId].value);
  }
  receive() external payable {}
}`, [deployerAddress, deployerAddress]],
  ];
}

async function l2MultiDeployTest(l2) {
  sectionHeader("GIWA multi-contract deployment test");
  const samples = contractSamples(l2.address);
  const total = samples.length;
  let deployed = 0;

  for (let idx = 0; idx < total; idx++) {
    const [title, src, ctorArgs] = samples[idx];
    printProgressBar(idx, total, `Deploying... ${title}`);
    try {
      const { abi, bytecode } = compileContract(title, src);
      const factory = new ethers.ContractFactory(abi, bytecode, l2.wallet);
      const deployTx = await factory.getDeployTransaction(...ctorArgs);
      const txHash = await buildAndSend(l2, deployTx, true);
      step("DEPLOY", `${title} deploying...`);
      info(`Tx: ${L2_EXPLORER_TX}${txHash}`);
      const rcpt = await waitReceiptWithProgress(l2.provider, txHash);
      if (!rcpt || rcpt.status !== 1) {
        err(`${title} deployment failed`);
        continue;
      }
      ok(`${title} deployed`);
      info(`Contract address: ${L2_EXPLORER_ADDR}${rcpt.contractAddress}`);
      deployed++;
    } catch (e) {
      err(`${title} deployment failed: ${e.message}`);
    }
  }
  printProgressBar(total, total, "Done");
  ok(`Multi-contract deployment complete! Success: ${deployed}/${total}`);
}

// ========================
// Distribute + bridge
// ========================

async function distributeAndBridge(l1, l2, allWallets) {
  if (allWallets.length < 2) {
    throw new Error("Need at least two private keys (first = source, rest = recipients)");
  }
  const sourceAddr = l1.address;
  const targets = allWallets.slice(1).map((w) => w.address);

  sectionHeader("Batch distribution + bridging");
  step("SOURCE", `Source account: ${fmtAddr(sourceAddr)}`);
  step("BALANCE", `L1 balance: ${fmtEth(await l1.provider.getBalance(sourceAddr))}`);
  step("TARGETS", `Target addresses: ${targets.length}`);
  step("AMOUNTS", `Per address distribution: ${fmtEth(AMOUNT_ETH_PER_TARGET)}`);
  const bridgeAmount = (AMOUNT_ETH_PER_TARGET * BigInt(Math.round(BRIDGE_FRACTION * 100))) / 100n;
  step("BRIDGE", `Per address bridge: ${fmtEth(bridgeAmount)}`);

  const [tipGwei, maxMult] = feeProfile(l1.name);
  const { priority, maxFee } = await getEip1559Fees(l1.provider, tipGwei, maxMult);
  const bridge = new ethers.Contract(ADDR_L1_STANDARD_BRIDGE, L1_STANDARD_BRIDGE_ABI, l1.wallet);

  const totalOps = targets.length * 2;
  let currentOp = 0;

  for (let idx = 0; idx < targets.length; idx++) {
    const toAddr = targets[idx];
    console.log(chalk.magenta(`\n${"─".repeat(60)}`));
    console.log(`Processing target [${idx + 1}/${targets.length}]: ${fmtAddr(toAddr)}`);
    console.log(chalk.magenta("─".repeat(60)));

    // 1) L1 transfer
    currentOp++;
    printProgressBar(currentOp - 1, totalOps, `L1 transfer to ${fmtAddr(toAddr)}`);
    if (!(await ensureFundsForTx(l1.provider, sourceAddr, AMOUNT_ETH_PER_TARGET, 21000, maxFee))) {
      throw new Error("Insufficient L1 balance");
    }
    const tx1 = {
      to: toAddr, value: AMOUNT_ETH_PER_TARGET,
      maxPriorityFeePerGas: priority, maxFeePerGas: maxFee, gasLimit: 21000n,
    };
    const h1 = await buildAndSend(l1, tx1, true);
    step("TX1", `L1 transfer: ${L1_EXPLORER_TX}${h1}`);
    const rcpt1 = await waitReceiptWithProgress(l1.provider, h1);
    if (!rcpt1 || rcpt1.status !== 1) { err("L1 transfer failed"); continue; }

    // 2) L1->L2 bridge
    currentOp++;
    printProgressBar(currentOp - 1, totalOps, `Bridging to ${fmtAddr(toAddr)}`);
    const populated = await bridge.depositETHTo.populateTransaction(toAddr, DEFAULT_L2_GAS_LIMIT_MSG, "0x");
    populated.value = bridgeAmount;
    populated.maxPriorityFeePerGas = priority;
    populated.maxFeePerGas = maxFee;
    const h2 = await buildAndSend(l1, populated, true);
    step("TX2", `L1 bridge: ${L1_EXPLORER_TX}${h2}`);
    const rcpt2 = await waitReceiptWithProgress(l1.provider, h2);
    if (!rcpt2 || rcpt2.status !== 1) { err("L1->L2 bridge failed"); continue; }

    ok(`Target ${idx + 1} processed`);
  }
  printProgressBar(totalOps, totalOps, "All done");
  ok("Batch distribution + bridging complete! L2 balances arrive in a few minutes");
}

// ========================
// One-click full flow
// ========================

async function runSingleCycle(l1, l2, allWallets) {
  const baseTasks = [
    ["🪙 Sepolia ERC-20 -> GIWA ERC-20", "deposit_erc20"],
    ["💰 GIWA ETH -> Sepolia ETH", "withdraw_eth"],
    ["🔄 GIWA ERC-20 -> Sepolia ERC-20", "withdraw_erc20"],
    ["🔁 GIWA ETH self-transfer test", "self_transfer"],
  ];
  const globalTasks = [["🚀 Multi-contract deployment test", "deploy_contracts"]];

  const totalAccounts = allWallets.length;
  const totalTasksPerAccount = baseTasks.length;
  const totalOps = totalAccounts * totalTasksPerAccount + globalTasks.length;

  step("PLAN", `Planning ${totalOps} operations`);
  step("BREAKDOWN", `${totalAccounts} addresses × ${totalTasksPerAccount} tasks + ${globalTasks.length} global tasks`);

  let currentOp = 0, successCount = 0;
  const failedAccounts = [];
  const minL1 = ethers.parseEther("0.01");
  const minL2 = ethers.parseEther("0.005");

  for (let ai = 0; ai < totalAccounts; ai++) {
    const w = allWallets[ai];
    console.log(chalk.magenta(`\n${"=".repeat(70)}`));
    console.log(`🎯 Testing account [${ai + 1}/${totalAccounts}]: ${fmtAddr(w.address)}`);
    console.log(chalk.magenta("=".repeat(70)));

    const accL1 = new Chain(l1.name, l1.rpc, l1.provider, w);
    const accL2 = new Chain(l2.name, l2.rpc, l2.provider, w);
    const l1Balance = await accL1.provider.getBalance(w.address);
    const l2Balance = await accL2.provider.getBalance(w.address);
    step("BALANCE", `L1: ${fmtEth(l1Balance)}, L2: ${fmtEth(l2Balance)}`);

    if (l1Balance < minL1 && l2Balance < minL2) {
      warn("Account balance too low, skipping");
      failedAccounts.push([w.address, "insufficient balance"]);
      currentOp += totalTasksPerAccount;
      continue;
    }

    const accountTasks = [...baseTasks].sort(() => Math.random() - 0.5);
    let accountSuccess = 0;

    for (let ti = 0; ti < accountTasks.length; ti++) {
      const [taskName, taskType] = accountTasks[ti];
      currentOp++;
      printProgressBar(currentOp - 1, totalOps, `${fmtAddr(w.address)}: ${taskName}`);
      console.log(chalk.cyan(`\n▶ [${ti + 1}/${totalTasksPerAccount}] ${taskName}`));
      try {
        if (taskType === "deposit_erc20" && l1Balance >= minL1) {
          let { balance: tb } = await getErc20Balance(accL1, ADDR_L1_ERC20);
          if (tb === 0n) {
            step("AUTO", "L1 token balance is zero, attempting auto-claim...");
            if (await checkAndClaimErc20Balance(accL1, ADDR_L1_ERC20, ERC20_AMOUNT, "L1 ERC-20"))
              ({ balance: tb } = await getErc20Balance(accL1, ADDR_L1_ERC20));
          }
          if (tb > 0n) {
            const amt = tb < ERC20_AMOUNT ? tb : ERC20_AMOUNT;
            await depositErc20ToL2(accL1, accL2, ADDR_L1_ERC20, ADDR_L2_ERC20, amt);
          } else { warn("Could not obtain L1 ERC-20, skipping task"); continue; }
        } else if (taskType === "withdraw_eth" && l2Balance >= ethers.parseEther("0.001")) {
          await withdrawEthToL1ViaMessagePasser(accL2, accL1, WITHDRAW_ETH_AMOUNT);
        } else if (taskType === "withdraw_erc20" && l2Balance >= ethers.parseEther("0.001")) {
          const { balance: l2tb } = await getErc20Balance(accL2, ADDR_L2_ERC20);
          if (l2tb > 0n) {
            const amt = l2tb < ERC20_AMOUNT ? l2tb : ERC20_AMOUNT;
            await withdrawErc20ToL1(accL2, accL1, ADDR_L2_ERC20, amt);
          } else {
            warn("L2 ERC-20 balance is zero, skipping task");
            info("Tip: run Sepolia ERC-20 -> GIWA ERC-20 bridge first");
            continue;
          }
        } else if (taskType === "self_transfer" && l2Balance >= ethers.parseEther("0.001")) {
          await l2SelfTransferEth(accL2, ethers.parseEther("0.00005"));
        } else {
          warn("Skipping task (insufficient balance or condition not met)");
          continue;
        }
        accountSuccess++; successCount++;
        ok("Task complete");
        await sleep(randInt(3, 8) * 1000);
      } catch (e) {
        err(`Task failed: ${e.message}`);
        await sleep(2000);
      }
    }
    step("RESULT", `Account ${fmtAddr(w.address)}: ${accountSuccess}/${totalTasksPerAccount} tasks succeeded`);
    if (accountSuccess === 0) failedAccounts.push([w.address, "all tasks failed"]);
    if (ai < totalAccounts - 1) {
      info("Waiting 10-30s before next account...");
      await sleep(randInt(10, 30) * 1000);
    }
  }

  // Global tasks (use first account)
  console.log(chalk.magenta(`\n${"=".repeat(70)}`));
  console.log("🌍 Running global tasks");
  console.log(chalk.magenta("=".repeat(70)));
  for (const [taskName, taskType] of globalTasks) {
    currentOp++;
    printProgressBar(currentOp - 1, totalOps, `Global task: ${taskName}`);
    console.log(chalk.cyan(`\n▶ ${taskName}`));
    try {
      if (taskType === "deploy_contracts") {
        const deployChain = new Chain(l2.name, l2.rpc, l2.provider, allWallets[0]);
        await l2MultiDeployTest(deployChain);
        successCount++;
      }
    } catch (e) {
      err(`Global task failed: ${e.message}`);
    }
  }
  printProgressBar(totalOps, totalOps, "All done");

  sectionHeader("📊 Cycle results");
  step("SUCCESS", `Successful operations: ${successCount}/${totalOps}`);
  step("ACCOUNTS", `Tested accounts: ${totalAccounts}`);
  if (failedAccounts.length) {
    step("FAILED", `Failed accounts: ${failedAccounts.length}`);
    for (const [addr, reason] of failedAccounts) console.log(`  • ${fmtAddr(addr)}: ${reason}`);
  }
  const rate = totalOps > 0 ? (successCount / totalOps) * 100 : 0;
  if (rate >= 80) console.log(chalk.green(`🎉 Excellent! Success rate: ${rate.toFixed(1)}%`));
  else if (rate >= 60) console.log(chalk.yellow(`👍 Good! Success rate: ${rate.toFixed(1)}%`));
  else console.log(chalk.red(`🔧 Needs improvement! Success rate: ${rate.toFixed(1)}%`));
}

async function countdown24Hours() {
  const totalSeconds = 24 * 60 * 60;
  for (let remaining = totalSeconds; remaining > 0; remaining--) {
    const h = String(Math.floor(remaining / 3600)).padStart(2, "0");
    const m = String(Math.floor((remaining % 3600) / 60)).padStart(2, "0");
    const s = String(remaining % 60).padStart(2, "0");
    process.stdout.write(`\r${chalk.blue(`⏰ Until next cycle: ${h}:${m}:${s} (Ctrl+C to exit)`)}`);
    await sleep(1000);
  }
  console.log(chalk.green("\n⏰ 24h wait complete, starting next cycle"));
}

async function oneClickFlowRandom(l1, l2, allWallets, ask, autoLoop = false) {
  sectionHeader("🎲 One-click randomized full-flow test - 24h loop mode");
  step("MODE", "Multi-address loop test mode");
  step("ACCOUNTS", `Will test ${allWallets.length} addresses`);
  step("CYCLE", "Runs one full cycle every 24 hours");

  let choice = "n";
  if (autoLoop) choice = "y";
  else {
    try {
      choice = (await ask(chalk.yellow("\nStart 24h loop mode? [y/N]: "))).trim().toLowerCase();
    } catch { choice = "n"; }
  }

  if (choice !== "y" && choice !== "yes") {
    info("Running a single full-flow test");
    await runSingleCycle(l1, l2, allWallets);
    return;
  }

  ok("Starting 24h loop mode...");
  warn("Press Ctrl+C to exit the loop safely");
  let cycle = 1;
  while (true) {
    sectionHeader(`🔄 Cycle ${cycle} start`);
    step("TIME", `Start time: ${new Date().toISOString()}`);
    try {
      await runSingleCycle(l1, l2, allWallets);
      ok(`Cycle ${cycle} complete`);
    } catch (e) {
      err(`Cycle ${cycle} error: ${e.message}`);
    }
    cycle++;
    sectionHeader("⏰ Waiting for next cycle");
    await countdown24Hours();
  }
}

// ========================
// Menu
// ========================

async function printAccountInfo(l1, l2) {
  const l1Balance = await l1.provider.getBalance(l1.address);
  const l2Balance = await l2.provider.getBalance(l2.address);
  console.log(chalk.cyan("═".repeat(80)));
  console.log("📊 Account info");
  console.log(chalk.cyan("═".repeat(80)));
  console.log(`${chalk.yellow("Address:")} ${l1.address}`);
  console.log(`${chalk.blue("Sepolia ETH:")} ${fmtEth(l1Balance)}`);
  console.log(`${chalk.green("GIWA ETH:")} ${fmtEth(l2Balance)}`);
  console.log(chalk.cyan("═".repeat(80)));
}

function printMainMenu() {
  const items = [
    ["1", "🎯 Batch distribute + bridge", "Send 0.1 ETH from first account and bridge 0.05 ETH to all targets"],
    ["2", "🪙 Claim test tokens", "Claim ERC-20 test tokens from L1/L2 faucet (batch supported)"],
    ["3", "🪙 ERC-20 bridge (L1->L2)", "Sepolia ERC-20 -> GIWA ERC-20 (auto balance check + claim)"],
    ["4", "💰 ETH bridge (L2->L1)", "GIWA ETH -> Sepolia ETH"],
    ["5", "🔄 ERC-20 bridge (L2->L1)", "GIWA ERC-20 -> Sepolia ERC-20 (smart balance + auto claim)"],
    ["6", "🔁 L2 ETH self-transfer", "ETH transfer test within GIWA network"],
    ["7", "🚀 Contract deployment", "Deploy various contract types on GIWA"],
    ["8", "🎲 Multi-account loop test", "Loop test all addresses, optional 24h schedule"],
    ["0", "🚪 Exit", "Exit the test tool safely"],
  ];
  console.log(chalk.cyan("\n╔" + "═".repeat(70) + "╗"));
  console.log(`║${" ".repeat(25)}🌉 GIWA TEST MENU${" ".repeat(25)}║`);
  console.log(chalk.cyan("╠" + "═".repeat(70) + "╣"));
  for (const [key, title, desc] of items) {
    console.log(`║ ${chalk.white(`[${key}]`)} ${title.padEnd(28)}│ ${chalk.cyan(desc)}`);
  }
  console.log(chalk.cyan("╚" + "═".repeat(70) + "╝"));
}

// ========================
// Main
// ========================

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, res));

  try {
    const autoStartCycle = process.argv.includes("--auto-start-cycle");
    printBanner();

    sectionHeader("🌐 Network config");
    step("L1", `Sepolia RPC: ${L1_RPC_DEFAULT}`);
    step("L2", `GIWA RPC: ${L2_RPC_DEFAULT}`);

    sectionHeader("🔑 Loading accounts");
    const wallets = loadAllWallets();
    if (wallets.length < 1) throw new Error("No valid private key found in add.txt");
    ok(`Loaded ${wallets.length} account(s)`);

    sectionHeader("🔗 Connecting to networks");
    const providerL1 = await makeProvider(L1_RPC_DEFAULT);
    const providerL2 = await makeProvider(L2_RPC_DEFAULT);

    const first = wallets[0];
    const l1 = new Chain("Ethereum Sepolia", L1_RPC_DEFAULT, providerL1, first);
    const l2 = new Chain("GIWA Sepolia", L2_RPC_DEFAULT, providerL2, first);
    ok("All initialization complete");

    if (autoStartCycle) {
      ok("Auto-starting 24h loop mode");
      warn("Service mode, press Ctrl+C to exit safely");
      await oneClickFlowRandom(l1, l2, wallets, ask, true);
      rl.close();
      return;
    }

    ok("Entering interactive mode");
    while (true) {
      await printAccountInfo(l1, l2);
      printMainMenu();
      const choice = (await ask(chalk.yellow("\nSelect an action (0-8): "))).trim();
      try {
        if (choice === "1") await distributeAndBridge(l1, l2, wallets);
        else if (choice === "2") await claimTestTokensMenu(l1, l2, wallets, ask);
        else if (choice === "3") await depositErc20ToL2(l1, l2, ADDR_L1_ERC20, ADDR_L2_ERC20, ERC20_AMOUNT);
        else if (choice === "4") await withdrawEthToL1ViaMessagePasser(l2, l1, WITHDRAW_ETH_AMOUNT);
        else if (choice === "5") await withdrawErc20ToL1(l2, l1, ADDR_L2_ERC20, ERC20_AMOUNT);
        else if (choice === "6") await l2SelfTransferEth(l2, ethers.parseEther("0.00005"));
        else if (choice === "7") await l2MultiDeployTest(l2);
        else if (choice === "8") await oneClickFlowRandom(l1, l2, wallets, ask, false);
        else if (choice === "0") { console.log(chalk.green("Thanks for using the GIWA test tool! Bye! 👋")); break; }
        else { err("Invalid option, please choose again"); continue; }
        await ask(chalk.blue("\nPress Enter to return to the main menu..."));
      } catch (e) {
        err(`Execution error: ${e.message}`);
        await ask(chalk.blue("\nPress Enter to return to the main menu..."));
      }
    }
  } catch (e) {
    err(`Program initialization failed: ${e.message}`);
    rl.close();
    process.exit(1);
  }
  rl.close();
}

main();
