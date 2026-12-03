import { L } from "./settings-common.js";

export async function askSignOutAll(rotate) {
  const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
  return askConfirm({
    title: L("set.ui.signOutAll", "Sign out everywhere"),
    message: [
      L(
        "set.ui.signOutAllB",
        "This signs out every browser and phone, including this one. Each signs in again the usual way.",
      ),
      rotate
        ? L(
            "set.ui.signOutRotate",
            "Also replace the sign-in secret. Running agents stop until they are restarted.",
          )
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    okLabel: L("set.ui.signOutAll", "Sign out everywhere"),
    danger: true,
  });
}
