# GIWA Bridge Test Tool (JavaScript / Node.js)

A full-featured automation tool for testing the **GIWA ↔ Ethereum Sepolia** bridge.
It covers two-way ETH & ERC-20 bridging, batch distribution, contract deployment,
and multi-account loop stress tests. Good for solo devs self-testing, ecosystem
PoCs, and team integration checks.

This is a JavaScript port of the original Python tool
([optimus-a1/giwa-bot](https://github.com/optimus-a1/giwa-bot)), rewritten with
**ethers v6**, **solc**, and **chalk**. All output and comments are in English.

> ⚠ **TESTNET ONLY!** Never import mainnet private keys or use with real assets.

---

## ✨ What you can do

- **Sepolia ETH → GIWA ETH** (L1 → L2)
- **GIWA ETH → Sepolia ETH** (L2 → L1, via L2 MessagePasser; needs later prove/finalize)
- **Sepolia ERC-20 ↔ GIWA ERC-20** (with balance detection and `claimFaucet` attempts)
- **Batch distribution + bridge** (send 0.1 ETH from account #1 to the rest, auto-bridge half to GIWA)
- **GIWA L2 multi-contract deployment** (Minimal / Storage / ERC20 / ERC721 / ERC1155 / TimeLock / MultiSig)
- **One-click randomized full flow** (optional 24-hour unattended loop)

---

## 🧱 Project structure

```
giwa-bot-js/
├── bot.js            # main program
├── add.txt           # private keys, one per line (first = source account)
├── package.json
└── README.md
```

---

## 🚀 Setup

Requires **Node.js 18+** (tested on Node 22).

```bash
git clone https://github.com/shellproject318-wq/giwa-farming-bot.git
cd giwa-farming-bot
npm install
```

Put your testnet private keys in `add.txt`, one per line (with or without the `0x`
prefix). The **first key is the source/main account**; the rest are recipients for
batch distribution and loop testing.

```
0xYOUR_FIRST_PRIVATE_KEY
0xYOUR_SECOND_PRIVATE_KEY
```

### RPC configuration

RPC endpoints can be set two ways (environment variables take priority over `.env`):

**Option 1 — `.env` file** (recommended):

```bash
cp .env.example .env
# then edit .env
```

```
L1_RPC=https://ethereum-sepolia-rpc.publicnode.com
L2_RPC=https://sepolia-rpc.giwa.io
```

**Option 2 — environment variables:**

```bash
export L1_RPC="https://ethereum-sepolia-rpc.publicnode.com"
export L2_RPC="https://sepolia-rpc.giwa.io"
```

If neither is set, the public defaults above are used. Alternative Sepolia RPCs
you can try: `https://rpc.sepolia.org`, `https://1rpc.io/sepolia`,
`https://sepolia.drpc.org`.

---

## ▶ Usage

Interactive menu:

```bash
npm start
# or
node bot.js
```

Unattended 24-hour loop (service mode):

```bash
npm run auto
# or
node bot.js --auto-start-cycle
```

### Menu options

| # | Action | Description |
|---|--------|-------------|
| 1 | Batch distribute + bridge | Send 0.1 ETH from the first account and bridge 0.05 ETH to every target |
| 2 | Claim test tokens | Claim ERC-20 test tokens from the L1/L2 faucet (single or batch) |
| 3 | ERC-20 bridge (L1→L2) | Sepolia ERC-20 → GIWA ERC-20 (auto balance check + claim) |
| 4 | ETH bridge (L2→L1) | GIWA ETH → Sepolia ETH |
| 5 | ERC-20 bridge (L2→L1) | GIWA ERC-20 → Sepolia ERC-20 (smart balance detection + auto claim) |
| 6 | L2 ETH self-transfer | ETH transfer test within the GIWA network |
| 7 | Contract deployment | Deploy several contract types on GIWA |
| 8 | Multi-account loop test | Loop over all addresses, optional 24-hour schedule |
| 0 | Exit | Exit safely |

---

## 📇 Key addresses (GIWA / Sepolia testnet)

| Name | Address |
|------|---------|
| L1 Standard Bridge | `0x77b2ffc0F57598cAe1DB76cb398059cF5d10A7E7` |
| L2 Standard Bridge | `0x4200000000000000000000000000000000000010` |
| L2 Message Passer | `0x4200000000000000000000000000000000000016` |
| L1 ERC-20 (test) | `0x50B1eF6e0fe05a32F3E63F02f3c0151BD9004C7c` |
| L2 ERC-20 (test) | `0xB11E5c9070a57C0c33Df102436C440a2c73a4c38` |

---

## 📝 Notes

- **L2 → L1 withdrawals** are only *initiated* by this tool. Optimistic rollups
  require a challenge period (~7 days), after which you must **prove** and
  **finalize** the withdrawal on L1 separately.
- L1 → L2 deposits typically credit the L2 balance within a few minutes; the tool
  will wait and retry when an L2 balance is temporarily short.
- Fees use EIP-1559 with a per-network profile and automatic fee bump when a tx is
  reported as underpriced.

## ⚠ Disclaimer

For testnet use only. You are responsible for the keys you load and the
transactions you send. No warranty.
