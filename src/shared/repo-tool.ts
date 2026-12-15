import { z } from "zod";

export const repoToolSchema = z
  .object({
    bin: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/),
    brew: z
      .string()
      .regex(/^[a-z0-9][a-z0-9@+._-]*$/)
      .optional(),
    url: z.string().regex(/^https:\/\/\S+$/),
  })
  .strict();

export type RepoTool = z.infer<typeof repoToolSchema>;
