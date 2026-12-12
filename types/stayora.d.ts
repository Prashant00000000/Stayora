// Shared shapes and minimal Node globals for the type checker (tsconfig.json), so it runs without @types/node.
declare var require: { (id: string): any; main?: any };
declare var module: { exports: any };
declare var process: { env: Record<string, string | undefined>; argv: string[]; exitCode?: number; exit(code?: number): never };
declare var console: { log(...a: any[]): void; warn(...a: any[]): void; error(...a: any[]): void };
declare module "crypto";
declare module "zlib";
declare module "fs";

/** What the payment gateway reports for one refund (services/payments.js describeRefund). */
interface GatewayRefund { id: string; status: "pending" | "processed" | "failed"; amountPaise?: number; receipt?: string; arn?: string; test?: boolean }
/** One admin user, as far as permissions care (utils/roles.js). */
interface AdminLike { role?: string; adminRole?: string | null }
