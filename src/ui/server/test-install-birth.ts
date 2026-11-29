import { getProfile, getStateDir } from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import { readEnv } from "../../shared/profile.js";
import { TEST_INSTALL_ENV_KEY } from "../../shared/fixture-person.js";
import { birthClaim } from "../../shared/test-operator.js";

function born(): boolean {
  try {
    const profile = getProfile();
    return birthClaim({
      stateDir: getStateDir(),
      defaultStateDir: profile.stateDir,
      launchFlag: readEnv(profile, TEST_INSTALL_ENV_KEY) === "1",
      cli: product().cli,
    });
  } catch {
    return false;
  }
}

export const BORN_AS_TEST_INSTALL: boolean = born();
