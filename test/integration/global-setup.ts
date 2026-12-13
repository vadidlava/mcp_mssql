import { dropDatabase, enabled, listDisposableDatabases } from "./localdb.js";

/**
 * Removes disposable databases left behind by an earlier run that crashed
 * before its afterAll hooks could drop them (for example a worker killed by
 * the native ODBC driver). Runs before and after the suite, and only touches
 * names with the mcp_it_ prefix on the LocalDB instance.
 */
function sweep(phase: string): void {
    if (!enabled) return;
    for (const database of listDisposableDatabases()) {
        try {
            dropDatabase(database);
        } catch (error) {
            process.stderr.write(
                `[integration] ${phase}: could not drop leftover database ${database}: ${
                    error instanceof Error ? error.message : String(error)
                }\n`,
            );
        }
    }
}

export default function setup(): () => void {
    sweep("setup");
    return () => sweep("teardown");
}
