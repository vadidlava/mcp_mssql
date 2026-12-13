import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import {
    columnsFindSchema,
    objectDefinitionSchema,
    objectDependenciesSchema,
    objectDescribeSchema,
    objectDiffSchema,
    objectsListSchema,
    objectsSearchSchema,
    parametersFindSchema,
    schemasListSchema,
} from "./contracts.js";
import type { CatalogService } from "./service.js";

export class CatalogToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly service: CatalogService,
    ) {}

    register(server: McpServer): void {
        this.registrar.register(
            server,
            "schemas_list",
            {
                title: "List schemas",
                description: "List schemas in the selected database.",
                inputSchema: schemasListSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.listSchemas(args),
        );

        this.registrar.register(
            server,
            "objects_list",
            {
                title: "List database objects",
                description:
                    "List tables, views, procedures, functions, triggers, synonyms and sequences. Use this before writing SQL so names and schemas are not guessed. With signature:true, procedures and functions also return their parameters.",
                inputSchema: objectsListSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.listObjects(args),
        );

        this.registrar.register(
            server,
            "objects_search",
            {
                title: "Search database objects",
                description:
                    "Search object names and optionally SQL definitions. Useful for finding a table, view, procedure or function by keyword.",
                inputSchema: objectsSearchSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.searchObjects(args),
        );

        this.registrar.register(
            server,
            "object_describe",
            {
                title: "Describe a database object",
                description:
                    "Return columns, parameters (for procedures and functions), primary key, foreign keys, indexes and an estimated row count for a table, view or other object. has_default_value is only maintained for CLR routines; read T-SQL defaults from object_definition.",
                inputSchema: objectDescribeSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.describeObject(args),
        );

        this.registrar.register(
            server,
            "object_diff",
            {
                title: "Compare object catalogs",
                description:
                    "Compare objects and module definitions between two connections or databases, for example development against certification. Read-only; it does not diff table columns or indexes.",
                inputSchema: objectDiffSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.diffObjects(args),
        );

        this.registrar.register(
            server,
            "object_definition",
            {
                title: "Get object definition",
                description:
                    "Return the T-SQL definition of a view, procedure, function, trigger, check constraint or default constraint.",
                inputSchema: objectDefinitionSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.getDefinition(args),
        );

        this.registrar.register(
            server,
            "object_dependencies",
            {
                title: "Get object dependencies",
                description:
                    "Show objects referenced by and referencing the selected object, using sys.sql_expression_dependencies.",
                inputSchema: objectDependenciesSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.getDependencies(args),
        );

        this.registrar.register(
            server,
            "columns_find",
            {
                title: "Find columns",
                description:
                    "Find columns by name or data type across tables and views. Useful for locating fields such as customer_id or invoice_number.",
                inputSchema: columnsFindSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.findColumns(args),
        );

        this.registrar.register(
            server,
            "parameters_find",
            {
                title: "Find procedure and function parameters",
                description:
                    "Find parameters by name or data type across procedures and functions, optionally filtered by routine name or schema. Use it to locate the routine that accepts a given parameter instead of guessing a naming convention.",
                inputSchema: parametersFindSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => this.service.findParameters(args),
        );
    }
}
