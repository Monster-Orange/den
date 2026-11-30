import { readDenConfig } from "../../../shared/den-config.js";
import { readCatalog } from "../catalog.js";
import { buildAliasResolver, type AliasResolver } from "./alias.js";

export function loadAliasResolver(): AliasResolver {
  return buildAliasResolver(readDenConfig().graph, Object.keys(readCatalog()));
}
