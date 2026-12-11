export const RUNNABLE_KINDS = ["service", "stack", "stack_service"] as const;
export type RunnableKind = (typeof RUNNABLE_KINDS)[number];
