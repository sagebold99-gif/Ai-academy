/**
 * A task that failed because of what is in it (the model's reply didn't pass the checks, too few usable questions), not
 * because the agent, its model route or the database is broken. The runtime still retries it and shows it on Approvals,
 * but one such task never stops the whole agent (runAgent).
 */
export class TaskProblem extends Error {
  override name = "TaskProblem";
}
