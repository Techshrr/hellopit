export const TAXONOMY_MODULE = "taxonomy" as const;

export {
  createNode,
  createTab,
  getNodeBySlug,
  getTabBySlug,
  listActiveNodes,
  listActiveTabs,
  listAllNodesForAdmin,
  listAllTabsForAdmin,
  listNodesByIds,
  seedTaxonomy,
  TaxonomyError,
  updateNode,
  updateTab,
  type AdminNodeRecord,
  type AdminTabRecord,
  type PublicNode,
  type PublicTab,
  type SeedNodeInput,
  type SeedTabInput,
  type SeedTaxonomyInput,
} from "./service";
