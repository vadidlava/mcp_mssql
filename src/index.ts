#!/usr/bin/env node
import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ApplicationFactory } from "./core/application.js";
import { ErrorMapper } from "./core/errors.js";

async function main(): Promise<void> {
    const configuredEnvFile = process.env.MSSQL_MCP_ENV_FILE?.trim();
    const defaultEnvFile = path.resolve(".env");
    const envFile =
        configuredEnvFile ||
        (existsSync(defaultEnvFile) ? defaultEnvFile : undefined);
    if (envFile) {
        try {
            loadEnvFile(envFile);
        } catch (error) {
            process.stderr.write(
                `[mssql-mcp] ERROR Could not load ${configuredEnvFile ? "MSSQL_MCP_ENV_FILE" : ".env"}: ${
                    error instanceof Error ? error.message : String(error)
                }\n`,
            );
            process.exitCode = 1;
            return;
        }
    }

    const app = ApplicationFactory.create();
    const { config, logger, registry, server, jobs } = app;
    const transport = new StdioServerTransport();

    let shuttingDown = false;
    const shutdown = async (reason: string, exitCode = 0): Promise<void> => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info("Shutting down", { reason });
        try {
            await jobs.closeAll();
        } catch (error) {
            logger.warn(
                "Export shutdown warning",
                ErrorMapper.toPublicError(error),
            );
        }
        try {
            await registry.closeAll();
        } catch (error) {
            logger.warn(
                "Pool shutdown warning",
                ErrorMapper.toPublicError(error),
            );
        }
        try {
            await server.close();
        } catch (error) {
            logger.warn(
                "Server close warning",
                ErrorMapper.toPublicError(error),
            );
        }
        process.exit(exitCode);
    };

    process.on("SIGINT", () => {
        void shutdown("SIGINT");
    });
    process.on("SIGTERM", () => {
        void shutdown("SIGTERM");
    });
    process.on("uncaughtException", (error) => {
        logger.error("Uncaught exception", ErrorMapper.toPublicError(error));
        void shutdown("uncaughtException", 1);
    });
    process.on("unhandledRejection", (error) => {
        logger.error("Unhandled rejection", ErrorMapper.toPublicError(error));
        void shutdown("unhandledRejection", 1);
    });

    await server.connect(transport);
    logger.info("mssql-mcp ready", {
        profile: config.profile,
        connections: registry.list().map((spec) => spec.alias),
        defaultConnection: config.defaultAlias ?? null,
        exportDirectory: config.export.directory,
    });
}

main().catch((error) => {
    process.stderr.write(
        `[mssql-mcp] ERROR ${JSON.stringify(ErrorMapper.toPublicError(error))}\n`,
    );
    process.exit(1);
});
