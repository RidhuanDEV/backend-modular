import { colors, cursor, symbols } from "./terminal-theme.js";
import type { PromptOption } from "../types.js";

export function multiSelectPrompt<T>(
  message: string,
  options: readonly PromptOption<T>[],
  defaultSelected: readonly T[] = [],
): Promise<T[]> {
  return new Promise<T[]>((resolve) => {
    if (options.length === 0) {
      throw new Error("Cannot show multi-select prompt with empty options");
    }

    const selected = new Set<T>(defaultSelected);

    if (!process.stdin.isTTY) {
      const values = options
        .map((option) => option.value)
        .filter((value) => selected.has(value));
      const summary = values.length > 0 ? values.map(String).join(", ") : "none";
      process.stdout.write(
        `${colors.green}${symbols.check}${colors.reset} ${message}: ${summary}\n`,
      );
      resolve(values);
      return;
    }

    let currentIndex = 0;
    let hasRendered = false;

    const render = (): void => {
      if (hasRendered) {
        process.stdout.write(cursor.up(options.length) + "\r");
      }

      for (let i = 0; i < options.length; i++) {
        const option = options[i];
        if (option === undefined) continue;
        const isActive = i === currentIndex;
        const isChecked = selected.has(option.value);
        const pointer = isActive
          ? `${colors.brightCyan}${symbols.pointer}${colors.reset}`
          : " ";
        const box = isChecked
          ? `${colors.green}[x]${colors.reset}`
          : `${colors.gray}[ ]${colors.reset}`;
        const label = isActive
          ? `${colors.brightCyan}${colors.bold}${option.label}${colors.reset}`
          : isChecked
            ? `${colors.green}${option.label}${colors.reset}`
            : `${colors.gray}${option.label}${colors.reset}`;
        const hint =
          option.hint !== undefined
            ? ` ${colors.dim}(${option.hint})${colors.reset}`
            : "";
        process.stdout.write(`${cursor.clearLine} ${pointer} ${box} ${label}${hint}\n`);
      }

      hasRendered = true;
    };

    process.stdout.write(
      `${colors.cyan}${symbols.question}${colors.reset} ${colors.bold}${message}${colors.reset} ${colors.dim}(Arrows to move, Space to toggle, A all, Enter to confirm)${colors.reset}\n`,
    );
    process.stdout.write(cursor.hide);
    render();

    const cleanup = (): void => {
      process.stdin.removeListener("data", onKeypress);
      if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
        process.stdin.setRawMode(false);
      }
      process.stdout.write(cursor.show);
    };

    const onKeypress = (chunk: Buffer): void => {
      const key = chunk.toString("utf8");

      if (key === "\u0003") {
        cleanup();
        process.stdout.write("\nAborted.\n");
        process.exit(130);
      }

      if (key === "\u001b[A" || key === "k" || key === "w") {
        currentIndex = (currentIndex - 1 + options.length) % options.length;
        render();
        return;
      }

      if (key === "\u001b[B" || key === "j" || key === "s") {
        currentIndex = (currentIndex + 1) % options.length;
        render();
        return;
      }

      if (key === " ") {
        const current = options[currentIndex];
        if (current !== undefined) {
          if (selected.has(current.value)) selected.delete(current.value);
          else selected.add(current.value);
          render();
        }
        return;
      }

      if (key === "a" || key === "A") {
        if (selected.size === options.length) selected.clear();
        else for (const option of options) selected.add(option.value);
        render();
        return;
      }

      if (key === "\r" || key === "\n") {
        cleanup();
        process.stdout.write(cursor.up(options.length + 1) + "\r");
        process.stdout.write(cursor.clearDown);

        const chosen = options
          .filter((option) => selected.has(option.value))
          .map((option) => option.value);
        const chosenLabels = options
          .filter((option) => selected.has(option.value))
          .map((option) => option.label);
        const summary = chosenLabels.length > 0 ? chosenLabels.join(", ") : "Core only";
        process.stdout.write(
          `${colors.green}${symbols.check}${colors.reset} ${colors.bold}${message}:${colors.reset} ${colors.brightCyan}${summary}${colors.reset}\n`,
        );
        resolve(chosen);
      }
    };

    if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
      process.stdin.setRawMode(true);
      process.stdin.resume();
    }
    process.stdin.on("data", onKeypress);
  });
}
