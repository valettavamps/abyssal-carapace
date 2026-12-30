export interface Env {
  PLAYER_CARRIER: DurableObjectNamespace;
  OCEAN_WORLD: DurableObjectNamespace;
  ASSETS?: Fetcher;
  SOLANA_CLUSTER?: string;
  SOLANA_RPC_URL?: string;
  PAINT_BAY_TREASURY?: string;
  PAINT_BAY_FEE_LAMPORTS?: string;
  PAINT_BAY_FEE_USDC_UNITS?: string;
  USDC_MINT_DEVNET?: string;
  CORATIDE_COLLECTION_MINT?: string;
}
