import { execFileSync } from "node:child_process";

/**
 * Helpers for the opt-in integration suite. Everything here targets a
 * disposable LocalDB instance; never point MSSQL_TEST_SERVER at a shared or
 * lab server.
 */

export const serverName = "(localdb)\\MSSQLLocalDB";
export const enabled =
    process.env.MSSQL_TEST_SERVER === serverName &&
    process.env.MSSQL_TEST_ALLOW_WRITES === "1";
export const driver =
    process.env.MSSQL_TEST_DRIVER ?? "ODBC Driver 17 for SQL Server";

const sqlcmd = process.env.SQLCMD ?? "sqlcmd";

export function runSql(sql: string, database?: string): void {
    execFileSync(
        sqlcmd,
        [
            "-S",
            serverName,
            "-E",
            "-b",
            ...(database ? ["-d", database] : []),
            "-Q",
            sql,
        ],
        {
            stdio: "pipe",
            timeout: 60000,
        },
    );
}

export function queryNumber(sql: string, database?: string): number {
    const output = execFileSync(
        sqlcmd,
        [
            "-S",
            serverName,
            "-E",
            "-b",
            ...(database ? ["-d", database] : []),
            "-h",
            "-1",
            "-W",
            "-Q",
            sql,
        ],
        { encoding: "utf8", timeout: 60000 },
    );
    const value = Number(output.trim());
    if (!Number.isFinite(value)) {
        throw new Error(
            `Expected a numeric result from sqlcmd, got "${output.trim()}".`,
        );
    }
    return value;
}

export function disposableDatabaseName(prefix = "mcp_it"): string {
    return `${prefix}_${Date.now()}_${process.pid}`;
}

export function listDisposableDatabases(): string[] {
    const output = execFileSync(
        sqlcmd,
        [
            "-S",
            serverName,
            "-E",
            "-b",
            "-h",
            "-1",
            "-W",
            "-Q",
            "SET NOCOUNT ON; SELECT name FROM sys.databases WHERE name LIKE 'mcp\\_it\\_%' ESCAPE '\\'",
        ],
        { encoding: "utf8", timeout: 60000 },
    );
    return output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((name) => /^mcp_it_[A-Za-z0-9_]+$/.test(name));
}

export function dropDatabase(database: string): void {
    runSql(
        `ALTER DATABASE [${database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
         DROP DATABASE [${database}];`,
    );
}
