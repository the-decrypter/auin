# Public worker registration

The public registry records the wallet and worker identifier used to join or leave. A deployment is required before the public option can accept enrollments. The default chain is Base Sepolia, a public Ethereum testnet.

1. Compile AuinRegistry.sol with Solidity 0.8.30. Deploy the contract with an EVM wallet on Base Sepolia. The deployer has no special contract permissions after deployment.
2. Verify the source in the chain explorer and add the deployment address to config.json. Commit the address and distribute the updated app. Operators may set AUIN_REGISTRY_ADDRESS locally for a test deployment.
3. In AUIN Settings, select **Join public blockchain** in a browser with an EVM wallet. Confirm the request in your wallet and wait for the next safe block. Then select **Verify membership and share**. To leave the registry, use **Leave public registry** and confirm in your wallet. **Stop sharing** is immediate and local.
4. View membership events directly on the contract explorer. A registration is paired with a wallet and worker ID. It is a declaration of membership rather than proof of completed work, available capacity, or entitlement to rewards.

The blockchain receives the wallet address and a worker identifier derived from the worker public key. Keep IP addresses, pairing codes, and prompts off-chain. A public registry entry does not make the worker reachable from the internet. Model access still requires an authenticated connection over the LAN or a private VPN. [Base network information](https://docs.base.org/base-chain/network-information)
