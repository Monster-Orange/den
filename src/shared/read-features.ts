import { readDenConfig } from "./den-config.js";
import { featuresOf, type Features } from "./features.js";

export function readFeatures(): Features {
  try {
    return featuresOf(readDenConfig());
  } catch {
    return featuresOf({});
  }
}
