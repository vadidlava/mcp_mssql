import type { LogLevel } from "./config.js";

export interface Logger {
    debug(message: string, meta?: unknown): void;
    info(message: string, meta?: unknown): void;
    warn(message: string, meta?: unknown): void;
    error(message: string, meta?: unknown): void;
}

const ORDER: Record<LogLevel, number> = {
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
};

function redact(value: unknown, depth = 0): unknown {
    if (depth > 4) return "[depth-limit]";
    if (Array.isArray(value))
        return value.map((item) => redact(item, depth + 1));
    if (value && typeof value === "object") {
        const result: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(
            value as Record<string, unknown>,
        )) {
            if (/password|pwd|secret|token|credential/i.test(key)) {
                result[key] = "[redacted]";
            } else {
                result[key] = redact(item, depth + 1);
            }
        }
        return result;
    }
    return value;
}

/**
 * Structured logger for stdio MCP servers: writes JSON-safe lines to stderr only,
 * because stdout carries the protocol.
 */
export class ConsoleLogger implements Logger {
    private readonly threshold: number;

    constructor(level: LogLevel) {
        this.threshold = ORDER[level];
    }

    debug(message: string, meta?: unknown): void {
        this.write("debug", message, meta);
    }

    info(message: string, meta?: unknown): void {
        this.write("info", message, meta);
    }

    warn(message: string, meta?: unknown): void {
        this.write("warn", message, meta);
    }

    error(message: string, meta?: unknown): void {
        this.write("error", message, meta);
    }

    private write(entryLevel: LogLevel, message: string, meta?: unknown): void {
        if (ORDER[entryLevel] < this.threshold) return;
        const suffix =
            meta === undefined ? "" : ` ${JSON.stringify(redact(meta))}`;
        process.stderr.write(
            `[mssql-mcp] ${entryLevel.toUpperCase()} ${message}${suffix}\n`,
        );
    }
}

export class LoggerFactory {
    static create(level: LogLevel): Logger {
        return new ConsoleLogger(level);
    }
}
