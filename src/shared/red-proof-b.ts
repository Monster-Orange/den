import { redProofA } from "./red-proof-a.js";

export const redProofB = (n: number): number => (n > 0 ? redProofA(n - 1) : 1);
