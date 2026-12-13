import type { AppConfig } from "./config.js";
import type { Logger } from "./logger.js";
import type { PoolRegistry } from "./connections/pool-registry.js";

export interface AppContext {
    config: AppConfig;
    registry: PoolRegistry;
    logger: Logger;
}
