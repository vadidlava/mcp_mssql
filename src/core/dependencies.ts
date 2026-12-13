import type { SqlReader } from "./query.js";

/**
 * Core collaborators a feature service depends on. Built once by the
 * composition root and injected, so services never reach into a global.
 */
export interface ServiceDependencies {
    reader: SqlReader;
}
