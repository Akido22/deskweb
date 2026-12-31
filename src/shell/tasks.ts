import type { CommandExit } from "./shell";

export type BackgroundTaskStatus =
  "running" | "completed" | "failed" | "stopped";

export interface BackgroundTask {
  /** Short id shown by tasklist, e.g. "task-1". */
  id: string;
  command: string;
  status: BackgroundTaskStatus;
  exitCode: CommandExit | null;
  startedAt: number;
  finishedAt: number | null;
}

/** Maximum number of background tasks that may run at the same time. */
export const MAX_BACKGROUND_TASKS = 8;
/** Finished tasks are dropped oldest-first beyond this many entries. */
export const MAX_KEPT_TASKS = 32;

export type StartTaskResult =
  { ok: true; task: BackgroundTask } | { ok: false; message: string };

/**
 * Per-shell background task table. Tasks are started by `start /b <line>` and
 * run through the shell grammar; stopping aborts their signal and removes them
 * from the table. Finished tasks stay listed until taskkill or until the table
 * grows past MAX_KEPT_TASKS.
 */
export class BackgroundTasks {
  private readonly tasks: BackgroundTask[] = [];
  private readonly controllers = new Map<string, AbortController>();
  private nextId = 1;

  constructor(
    private readonly run: (
      line: string,
      signal: AbortSignal,
    ) => Promise<CommandExit>,
  ) {}

  start(command: string): StartTaskResult {
    const running = this.tasks.filter(
      (task) => task.status === "running",
    ).length;
    if (running >= MAX_BACKGROUND_TASKS) {
      return {
        ok: false,
        message: `Too many background tasks (limit ${MAX_BACKGROUND_TASKS} running). Stop one with taskkill.`,
      };
    }
    while (this.tasks.length >= MAX_KEPT_TASKS) {
      const finished = this.tasks.findIndex(
        (task) => task.status !== "running",
      );
      if (finished < 0) {
        break;
      }
      this.tasks.splice(finished, 1);
    }

    const id = `task-${this.nextId}`;
    this.nextId += 1;
    const controller = new AbortController();
    const task: BackgroundTask = {
      id,
      command,
      status: "running",
      exitCode: null,
      startedAt: Date.now(),
      finishedAt: null,
    };
    this.tasks.push(task);
    this.controllers.set(id, controller);
    void (async () => {
      let exit: CommandExit;
      try {
        exit = await this.run(command, controller.signal);
      } catch {
        exit = 1;
      }
      this.controllers.delete(id);
      if (task.status === "running") {
        task.exitCode = exit;
        task.finishedAt = Date.now();
        task.status =
          exit === 0
            ? "completed"
            : controller.signal.aborted
              ? "stopped"
              : "failed";
      }
    })();
    return { ok: true, task };
  }

  list(): readonly BackgroundTask[] {
    return this.tasks;
  }

  /** Abort and remove a task by id; finished tasks are simply removed. */
  stop(id: string): BackgroundTask | undefined {
    const index = this.tasks.findIndex((task) => task.id === id.toLowerCase());
    if (index < 0) {
      return undefined;
    }
    const [task] = this.tasks.splice(index, 1);
    if (task === undefined) {
      return undefined;
    }
    const controller = this.controllers.get(task.id);
    this.controllers.delete(task.id);
    if (task.status === "running") {
      task.status = "stopped";
      task.finishedAt = Date.now();
    }
    task.exitCode = task.exitCode ?? 1;
    controller?.abort();
    return task;
  }

  /** Abort every running task (called when the shell is disposed). */
  stopAll(): void {
    for (const task of this.tasks) {
      if (task.status === "running") {
        task.status = "stopped";
        task.finishedAt = Date.now();
      }
    }
    for (const controller of this.controllers.values()) {
      controller.abort();
    }
    this.controllers.clear();
  }
}
