import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ExportJobManager } from "../features/export/jobs.js";
import { McpServerFactory } from "../server.js";
import { ConnectionFactory } from "./connections/connection-factory.js";
import { PoolRegistry } from "./connections/pool-registry.js";
import { ConfigLoader, type AppConfig, type Env } from "./config.js";
import type { AppContext } from "./context.js";
import { LoggerFactory, type Logger } from "./logger.js";

/**
 * Built object graph, ready to serve. The process entrypoint owns signals and
 * shutdown; the factory only composes and never calls `process.exit`.
 */
export interface Application {
    config: AppConfig;
    logger: Logger;
    registry: PoolRegistry;
    context: AppContext;
    server: McpServer;
    jobs: ExportJobManager;
}

export class ApplicationFactory {
    static create(env: Env = process.env): Application {
        const config = ConfigLoader.load(env);
        const logger = LoggerFactory.create(config.logLevel);
        const registry = new PoolRegistry(
            config,
            new ConnectionFactory(),
            logger,
        );
        const context: AppContext = { config, registry, logger };
        const { server, jobs } = McpServerFactory.create(context);
        return { config, logger, registry, context, server, jobs };
    }
}
