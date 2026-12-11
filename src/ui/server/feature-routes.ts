import { readFeatures } from "../../shared/read-features.js";
import {
  FEATURE_OFF,
  featureForPath,
  featureKey,
  featureOffText,
} from "../../shared/features.js";

export const homeWithoutLocal = (): string =>
  readFeatures().verify ? "/verify" : "/agents";

export function featureRefused(
  pathname: string,
  refuseApi: (body: object) => void,
  refusePage: () => void,
): boolean {
  const feature = featureForPath(pathname);
  if (!feature || readFeatures()[feature]) return false;
  if (pathname.startsWith("/api/"))
    refuseApi({
      ok: false,
      code: FEATURE_OFF,
      key: featureKey(feature),
      error: featureOffText(feature),
    });
  else refusePage();
  return true;
}
