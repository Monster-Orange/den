import {
  GateLockBusy,
  gateLocked,
  gateRefusal,
  GateSharedFolder,
  type GateSettingsPatch,
  type GateStore,
} from "../../gate/store.js";
import { product } from "../../shared/product.js";
import { actorLabel } from "../../sign-in/agent-actor.js";

export async function saveGateSettings(
  store: () => GateStore,
  patch: GateSettingsPatch,
  actor: Parameters<typeof actorLabel>[0] | null | undefined,
): Promise<(ReturnType<typeof gateRefusal> & { status: number }) | null> {
  try {
    await gateLocked(() =>
      store().writeSettings(
        patch,
        actor
          ? actorLabel(actor)
          : `${product().title} · Settings page · a person`,
      ),
    );
    return null;
  } catch (e) {
    if (e instanceof GateSharedFolder)
      return { ...gateRefusal(e), status: 409 };
    if (!(e instanceof GateLockBusy)) throw e;
    return {
      ok: false,
      code: "gate_lock_busy",
      error:
        "the gate's lock stayed busy (a slot decision was being made), so nothing was saved: save again",
      status: 503,
    };
  }
}
