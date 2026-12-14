// Shared shapes for the type checker (tsconfig.json). Node's own types come from @types/node.

/** What the payment gateway reports for one refund (services/payments.js describeRefund). */
interface GatewayRefund { id: string; status: "pending" | "processed" | "failed"; amountPaise?: number; receipt?: string; arn?: string; test?: boolean }
/** One admin user, as far as permissions care (utils/roles.js). */
interface AdminLike { role?: string; adminRole?: string | null }
