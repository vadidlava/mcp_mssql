import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SqlGuard } from "../../core/guard.js";
import { Numbers } from "../../core/numbers.js";
import { ToolAnnotationsCatalog } from "../../mcp/annotations.js";
import type { ToolRegistrar } from "../../mcp/registrar.js";
import {
    exportCancelSchema,
    exportStartSchema,
    exportStatusSchema,
} from "./contracts.js";
import type { ExportJobManager } from "./jobs.js";

export class ExportToolFactory {
    constructor(
        private readonly registrar: ToolRegistrar,
        private readonly jobs: ExportJobManager,
    ) {}

    register(server: McpServer): void {
        this.registrar.register(
            server,
            "export_start",
            {
                title: "Start a data export",
                description:
                    "Start an asynchronous read-only CSV or JSONL export and write it to a local temp file. Poll with export_status. Use this for large result sets instead of query_run. The job is returned under `job`; use `job.jobId` with export_status and export_cancel. The same job fields are also copied at the top level for compatibility; prefer `job`.",
                inputSchema: exportStartSchema.shape,
                annotations: ToolAnnotationsCatalog.EXPORT,
            },
            async (args) => {
                SqlGuard.assertReadOnly(args.sql);
                const config = this.registrar.context.config;
                const maxExportRows = config.limits.maxExportRows;
                const maxExportBytes = config.limits.maxExportBytes;
                const maxRows = Math.min(
                    Numbers.clamp(
                        args.maxRows,
                        Math.min(100000, maxExportRows),
                        1,
                        maxExportRows,
                    ),
                    maxExportRows,
                );
                const maxBytes = Math.min(
                    Numbers.clamp(
                        args.maxBytes,
                        maxExportBytes,
                        1024,
                        maxExportBytes,
                    ),
                    maxExportBytes,
                );
                const waitMs = Numbers.clamp(args.waitMs, 2000, 0, 10000);

                const job = await this.jobs.start(
                    {
                        connection: args.connection,
                        database: args.database,
                        sql: args.sql,
                        params: args.params,
                        format: args.format ?? "csv",
                        maxRows,
                        maxBytes,
                        timeoutMs: config.limits.exportTimeoutMs,
                    },
                    waitMs,
                );
                return { ...job, job };
            },
        );

        this.registrar.register(
            server,
            "export_status",
            {
                title: "Check export status",
                description:
                    "Return an export job by jobId, or list recent export jobs when jobId is omitted. With jobId the job is returned under `job` (top-level copies kept for compatibility). Without jobId, recent jobs are returned under `jobs`. Completed jobs include the local file path, row count and byte size.",
                inputSchema: exportStatusSchema.shape,
                annotations: ToolAnnotationsCatalog.READ_ONLY,
            },
            async (args) => {
                if (args.jobId) {
                    const job = this.jobs.get(args.jobId);
                    return { ...job, job };
                }
                return { jobs: this.jobs.list(20) };
            },
        );

        this.registrar.register(
            server,
            "export_cancel",
            {
                title: "Cancel an export",
                description:
                    "Cancel a queued or running export. The partial file is deleted; a completed export is not changed.",
                inputSchema: exportCancelSchema.shape,
                annotations: ToolAnnotationsCatalog.EXPORT,
            },
            async (args) => {
                const job = this.jobs.cancel(args.jobId);
                return { ...job, job };
            },
        );
    }
}
