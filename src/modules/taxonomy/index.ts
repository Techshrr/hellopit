export const TAXONOMY_MODULE = "taxonomy" as const;

export {
  getNodeBySlug,
  getTabBySlug,
  listActiveNodes,
  listActiveTabs,
  listNodesByIds,
  seedTaxonomy,
  type PublicNode,
  type PublicTab,
  type SeedNodeInput,
  type SeedTabInput,
  type SeedTaxonomyInput,
} from "./service";
