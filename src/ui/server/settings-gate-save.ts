import {
  GateLockBusy,
  gateLocked,
  type GateSettingsPatch,
  type GateStore,
} from "../../gate/store.js";
import { product } from "../../shared/product.js";
import { actorLabel } from "../../sign-in/agent-actor.js";

export async function saveGateSettings(
  store: () => GateStore,
  patch: GateSettingsPatch,
  actor: Parameters<typeof actorLabel>[0] | null | undefined,
): Promise<boolean> {
  try {
    await gateLocked(() =>
      store().writeSettings(
        patch,
        actor
          ? actorLabel(actor)
          : `${product().title} · Settings page · a person`,
      ),
    );
    return true;
  } catch (e) {
    if (!(e instanceof GateLockBusy)) throw e;
    return false;
  }
}
