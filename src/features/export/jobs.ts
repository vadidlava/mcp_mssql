import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import type { AppContext } from "../../core/context.js";
import { ErrorMapper, AppError, type ErrorCode } from "../../core/errors.js";
import { SqlGuard } from "../../core/guard.js";
import type { QueryParams } from "../../core/stream.js";
import type { ExportService } from "./service.js";

export type ExportState =
    "queued" | "running" | "cancelling" | "completed" | "failed" | "cancelled";

export interface ExportJobRequest {
    connection?: string;
    database?: string;
    sql: string;
    params?: QueryParams;
    format: "csv" | "jsonl";
    maxRows: number;
    maxBytes: number;
    timeoutMs: number;
}

export interface ExportJobView {
    jobId: string;
    state: ExportState;
    format: "csv" | "jsonl";
    connection: string;
    database: string;
    filePath: string;
    createdAt: string;
    startedAt?: string;
    completedAt?: string;
    rowCount: number;
    bytes: number;
    columns: string[];
    truncated: boolean;
    cancelRequested: boolean;
    error?: string;
    errorCode?: ErrorCode;
    errorHint?: string;
    hint?: string;
}

interface ExportJob {
    id: string;
    request: ExportJobRequest;
    format: "csv" | "jsonl";
    connection: string;
    database: string;
    filePath: string;
    state: ExportState;
    createdAt: string;
    startedAt?: string;
    completedAt?: string;
    rowCount: number;
    bytes: number;
    columns: string[];
    truncated: boolean;
    cancelRequested: boolean;
    error?: string;
    errorCode?: ErrorCode;
    errorHint?: string;
    controller: AbortController;
    done: Promise<void>;
    resolveDone: () => void;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTerminal(state: ExportState): boolean {
    return state === "completed" || state === "failed" || state === "cancelled";
}

function isCancelled(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    return (error as { code?: string }).code === "CANCELLED";
}

export class ExportJobManager {
    private readonly jobs = new Map<string, ExportJob>();
    private readonly waiters: Array<{ job: ExportJob; resolve: () => void }> =
        [];
    private active = 0;
    private cleanupRunning = false;

    constructor(
        private readonly context: AppContext,
        private readonly exportService: ExportService,
    ) {}

    private get maxConcurrent(): number {
        return this.context.config.limits.maxConcurrentExports;
    }

    private get retentionMs(): number {
        return this.context.config.export.retentionHours * 60 * 60 * 1000;
    }

    async start(
        request: ExportJobRequest,
        waitMs = 2000,
    ): Promise<ExportJobView> {
        SqlGuard.assertReadOnly(request.sql);
        const spec = this.context.registry.getSpec(request.connection);
        const database = request.database?.trim() || spec.database;
        const id = randomUUID();
        const filePath = path.join(
            this.context.config.export.directory,
            `${id}.${request.format}`,
        );

        await mkdir(this.context.config.export.directory, { recursive: true });
        await this.cleanup();

        let resolveDone: (() => void) | undefined;
        const done = new Promise<void>((resolve) => {
            resolveDone = resolve;
        });

        const job: ExportJob = {
            id,
            request: {
                ...request,
                connection: spec.alias,
                database,
                params: request.params ? { ...request.params } : undefined,
            },
            format: request.format,
            connection: spec.alias,
            database,
            filePath,
            state: "queued",
            createdAt: new Date().toISOString(),
            rowCount: 0,
            bytes: 0,
            columns: [],
            truncated: false,
            cancelRequested: false,
            controller: new AbortController(),
            done,
            resolveDone: resolveDone ?? (() => undefined),
        };

        this.jobs.set(id, job);
        // `run` handles export failures itself; this guard only covers a task
        // rejected before or outside that handler. An unhandled rejection reaches
        // `process.on("unhandledRejection")`, which stops the whole server.
        void this.run(job).catch((error: unknown) => {
            // Same fields the internal handler sets: a `failed` job with no reason
            // leaves `export_status` unable to explain what happened.
            const mapped = ErrorMapper.mapSqlError(error);
            job.error = mapped.message;
            job.errorCode = mapped.code;
            job.errorHint = mapped.hint;
            this.context.logger.error("Export job task failed", {
                jobId: job.id,
                code: mapped.code,
                message: mapped.message,
                ...(mapped.hint ? { hint: mapped.hint } : {}),
            });
            this.finish(job, "failed");
        });

        if (waitMs > 0) {
            await Promise.race([job.done, delay(Math.min(waitMs, 10000))]);
        }
        return this.view(job);
    }

    get(jobId: string): ExportJobView {
        return this.view(this.requireJob(jobId));
    }

    list(limit = 20): ExportJobView[] {
        return Array.from(this.jobs.values())
            .sort((left, right) =>
                right.createdAt.localeCompare(left.createdAt),
            )
            .slice(0, limit)
            .map((job) => this.view(job));
    }

    cancel(jobId: string): ExportJobView {
        const job = this.requireJob(jobId);
        if (isTerminal(job.state)) return this.view(job);

        job.cancelRequested = true;
        job.controller.abort();
        if (job.state === "queued") {
            this.finish(job, "cancelled");
        } else {
            job.state = "cancelling";
        }
        return this.view(job);
    }

    async closeAll(): Promise<void> {
        for (const job of this.jobs.values()) {
            if (!isTerminal(job.state)) {
                job.cancelRequested = true;
                job.controller.abort();
            }
        }
        const running = Array.from(this.jobs.values())
            .filter((job) => !isTerminal(job.state))
            .map((job) => job.done);
        await Promise.race([Promise.allSettled(running), delay(5000)]);
    }

    private requireJob(jobId: string): ExportJob {
        const job = this.jobs.get(jobId);
        if (!job) {
            throw new AppError(
                "NOT_FOUND",
                `Export job \"${jobId}\" was not found.`,
                {
                    hint: "Use export_status without a jobId to list recent jobs.",
                },
            );
        }
        return job;
    }

    private async acquire(job: ExportJob): Promise<void> {
        if (this.active < this.maxConcurrent) {
            this.active++;
            return;
        }
        await new Promise<void>((resolve) => {
            this.waiters.push({ job, resolve });
        });
    }

    private release(): void {
        const next = this.waiters.shift();
        if (next) {
            next.resolve();
        } else {
            this.active = Math.max(0, this.active - 1);
        }
    }

    private async run(job: ExportJob): Promise<void> {
        await this.acquire(job);
        try {
            if (job.cancelRequested || job.state === "cancelled") {
                this.finish(job, "cancelled");
                return;
            }

            job.state = "running";
            job.startedAt = new Date().toISOString();

            const result = await this.exportService.exportToFile({
                ...job.request,
                format: job.format,
                filePath: job.filePath,
                timeoutMs: job.request.timeoutMs,
                csvBom: this.context.config.export.csvBom,
                signal: job.controller.signal,
                onProgress: (rows, bytes) => {
                    job.rowCount = rows;
                    job.bytes = bytes;
                },
            });

            job.rowCount = result.rowCount;
            job.bytes = result.bytes;
            job.columns = result.columns;
            job.truncated = result.truncated;
            this.finish(job, "completed");
        } catch (error) {
            if (job.cancelRequested || isCancelled(error)) {
                this.finish(job, "cancelled");
            } else {
                const mapped = ErrorMapper.mapSqlError(error);
                job.error = mapped.message;
                job.errorCode = mapped.code;
                job.errorHint = mapped.hint;
                this.finish(job, "failed");
            }
        } finally {
            this.release();
            void this.cleanup().catch((error: unknown) => {
                this.context.logger.warn("Export cleanup failed", {
                    ...ErrorMapper.toPublicError(error),
                });
            });
        }
    }

    private finish(job: ExportJob, state: ExportState): void {
        if (isTerminal(job.state)) return;
        job.state = state;
        job.completedAt = new Date().toISOString();
        job.resolveDone();
    }

    private view(job: ExportJob): ExportJobView {
        const hint =
            job.state === "completed"
                ? "The file is ready. Use export_status with this jobId to re-check it."
                : job.state === "queued" ||
                    job.state === "running" ||
                    job.state === "cancelling"
                  ? "Use export_status with this jobId to poll progress."
                  : undefined;

        return {
            jobId: job.id,
            state: job.state,
            format: job.format,
            connection: job.connection,
            database: job.database,
            filePath: job.filePath,
            createdAt: job.createdAt,
            ...(job.startedAt ? { startedAt: job.startedAt } : {}),
            ...(job.completedAt ? { completedAt: job.completedAt } : {}),
            rowCount: job.rowCount,
            bytes: job.bytes,
            columns: job.columns,
            truncated: job.truncated,
            cancelRequested: job.cancelRequested,
            ...(job.error ? { error: job.error } : {}),
            ...(job.errorCode ? { errorCode: job.errorCode } : {}),
            ...(job.errorHint ? { errorHint: job.errorHint } : {}),
            ...(hint ? { hint } : {}),
        };
    }

    private async cleanup(): Promise<void> {
        if (this.cleanupRunning) return;
        this.cleanupRunning = true;
        try {
            const now = Date.now();
            for (const [id, job] of this.jobs) {
                if (!isTerminal(job.state) || !job.completedAt) continue;
                if (now - Date.parse(job.completedAt) < this.retentionMs)
                    continue;
                this.jobs.delete(id);
                try {
                    await unlink(job.filePath);
                } catch (error) {
                    this.context.logger.warn("Export file cleanup failed", {
                        filePath: job.filePath,
                        error:
                            error instanceof Error
                                ? error.message
                                : String(error),
                    });
                }
            }

            if (this.jobs.size > 100) {
                const terminal = Array.from(this.jobs.entries())
                    .filter(([, job]) => isTerminal(job.state))
                    .sort((left, right) =>
                        left[1].createdAt.localeCompare(right[1].createdAt),
                    );
                for (const [id, job] of terminal) {
                    if (this.jobs.size <= 100) break;
                    this.jobs.delete(id);
                    try {
                        await unlink(job.filePath);
                    } catch (error) {
                        this.context.logger.warn("Export file cleanup failed", {
                            filePath: job.filePath,
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        });
                    }
                }
            }
        } finally {
            this.cleanupRunning = false;
        }
    }
}
