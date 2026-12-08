export function isBrowser(): boolean {
    try {
        // Check if we're in Deno
        if (typeof (globalThis as { Deno?: unknown }).Deno !== 'undefined') {
            return false;
        }
        
        // Check if we're in Node.js
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            return false;
        }
        
        // Check if window or self (global in web workers) is defined
        const g = globalThis as { window?: unknown; self?: unknown };
        return typeof g.window !== 'undefined' || typeof g.self !== 'undefined';
    } catch (e) {
        // In case of any unexpected errors, assume it's not a browser
        return false;
    }
}