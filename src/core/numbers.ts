/**
 * Shared numeric guards. Previously every feature carried a private copy of
 * `clamp`, which drifted silently; there is exactly one implementation now.
 */
export class Numbers {
    static clamp(
        value: number | undefined,
        fallback: number,
        min: number,
        max: number,
    ): number {
        if (value === undefined || !Number.isFinite(value)) return fallback;
        return Math.min(Math.max(Math.trunc(value), min), max);
    }
}
