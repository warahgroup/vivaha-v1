import type { Env } from "../env";

/** Filled in by step 5 (memory extraction). Until then messages stay "pending" for the retry job. */
export async function scheduleExtraction(_env: Env, _messageId: string): Promise<void> {}
