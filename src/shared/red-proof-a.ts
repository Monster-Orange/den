import { redProofB } from "./red-proof-b.js";

export const redProofA = (n: number): number => (n > 0 ? redProofB(n - 1) : 0);
