import { isProgrammableNft, type ParsedNftMetadata } from "./metadata.js";

export interface RoyaltyCheckResult {
  pass: boolean;
  mint: string;
  fieldsChecked: string[];
  failures: string[];
  sellerFeeBasisPoints: number;
  verifiedCreator: boolean;
  collectionVerified: boolean;
  tokenStandard: number | null;
  ruleSet: string | null;
  spec: string;
}

export const ROYALTY_SPEC_CITATIONS = [
  "https://solana.com/developers/docs/tokens/metaplex",
  "https://www.metaplex.com/docs/smart-contracts/token-metadata/pnfts",
  "https://github.com/metaplex-foundation/mip/blob/main/mip-1.md",
  "https://help.magiceden.io/en/articles/6645652-how-optional-royalties-work-on-magic-eden-s-solana-marketplace",
] as const;

export function checkMagicEdenRoyalties(
  metadata: ParsedNftMetadata,
  expectedCollection?: string | null,
): RoyaltyCheckResult {
  const failures: string[] = [];
  const fieldsChecked = [
    "sellerFeeBasisPoints",
    "creators[].verified",
    "creators[].share",
    "collection.verified",
    "collection.key",
    "tokenStandard",
    "programmableConfig.ruleSet",
  ];

  if (!(metadata.sellerFeeBasisPoints > 0)) {
    failures.push("sellerFeeBasisPoints must be set and greater than 0");
  }
  if (!metadata.creators.length) {
    failures.push("creators array must be present");
  }
  const verifiedCreator = metadata.creators.some((creator) => creator.verified);
  if (!verifiedCreator) {
    failures.push("at least one creator must be verified");
  }
  const shareSum = metadata.creators.reduce((sum, creator) => sum + creator.share, 0);
  if (metadata.creators.length > 0 && shareSum !== 100) {
    failures.push("creator shares must sum to 100");
  }
  const collectionVerified = Boolean(metadata.collection?.verified);
  if (!metadata.collection) {
    failures.push("collection must be present");
  } else if (!metadata.collection.verified) {
    failures.push("collection must be verified");
  }
  if (expectedCollection && metadata.collection?.key !== expectedCollection) {
    failures.push("collection key must match the Coratide cosmetic collection");
  }
  if (metadata.tokenStandard != null && metadata.tokenStandard !== 0 && metadata.tokenStandard !== 4) {
    failures.push("tokenStandard must be NonFungible or ProgrammableNonFungible");
  }
  if (isProgrammableNft(metadata) && !metadata.ruleSet) {
    failures.push("programmable NFTs must carry a rule set for Magic Eden MIP-1 enforcement");
  }

  return {
    pass: failures.length === 0,
    mint: metadata.mint,
    fieldsChecked,
    failures,
    sellerFeeBasisPoints: metadata.sellerFeeBasisPoints,
    verifiedCreator,
    collectionVerified,
    tokenStandard: metadata.tokenStandard,
    ruleSet: metadata.ruleSet,
    spec: "Magic Eden enforced royalties: Metaplex sellerFeeBasisPoints, verified creator, verified collection; pNFT/MIP-1 rule set when tokenStandard is ProgrammableNonFungible. Magic Eden treats MIP-1 collections as mandatory-royalty.",
  };
}
