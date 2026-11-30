
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { readFile } from "fs/promises";
import { resolve } from "path";
import { enginePath } from "../../../../shared/engine.js";

export class OpenAPIValidator {
  private ajv: Ajv;
  private schemas: Map<string, unknown> = new Map();

  constructor() {
    this.ajv = new Ajv({
      allErrors: true,
      verbose: true,
      strict: false,
    });
    addFormats(this.ajv);
  }

  async loadSpec(specPath: string): Promise<void> {
    const fullPath = resolve(enginePath("src/gate/pillars/api/schemas"), specPath);

    try {
      const content = await readFile(fullPath, "utf-8");
      const spec = JSON.parse(content);

      if (spec.components && spec.components.schemas) {
        for (const [name, schema] of Object.entries(spec.components.schemas)) {
          this.schemas.set(name, schema as object);
          this.ajv.addSchema(schema as object, name);
        }
      }
    } catch (error) {
      throw new Error(
        `Failed to load OpenAPI spec from ${specPath}: ${(error as Error).message}`,
      );
    }
  }

  validate(
    schemaName: string,
    data: unknown,
  ): { valid: boolean; errors: string[] } {
    const schema = this.schemas.get(schemaName);

    if (!schema) {
      return {
        valid: false,
        errors: [
          `Schema "${schemaName}" not found. Available schemas: ${Array.from(this.schemas.keys()).join(", ")}`,
        ],
      };
    }

    const valid = this.ajv.validate(schema, data);

    if (!valid && this.ajv.errors) {
      const errors = this.ajv.errors.map((err) => {
        const path = err.instancePath || "root";
        return `${path}: ${err.message}`;
      });

      return { valid: false, errors };
    }

    return { valid: true, errors: [] };
  }

  validateOrThrow(schemaName: string, data: unknown): void {
    const result = this.validate(schemaName, data);

    if (!result.valid) {
      throw new Error(
        `Schema validation failed for "${schemaName}":\n${result.errors.join("\n")}`,
      );
    }
  }

  getAvailableSchemas(): string[] {
    return Array.from(this.schemas.keys());
  }

  hasSchema(schemaName: string): boolean {
    return this.schemas.has(schemaName);
  }
}

export const openApiValidator = new OpenAPIValidator();
