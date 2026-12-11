import {
  startStuckWatch as watch,
  type StuckWatchDeps,
} from "../../coach/stuck-watch.js";
import { tellRepoLead } from "./lead-routing.js";

export const startStuckWatch = (d: StuckWatchDeps) =>
  watch({ tell: tellRepoLead, ...d });
