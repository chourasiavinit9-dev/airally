/**
 * Server-facing re-export facade delegating community dual-ledger math to `src/lib/impactEngine.ts`.
 */
export {
  computeDualLedger,
  type DualLedgerResult,
  type LedgerActionCount,
} from '../src/lib/impactEngine.ts';
