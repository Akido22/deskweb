import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";

const KEYS = [
  ["7", "8", "9", "/"],
  ["4", "5", "6", "*"],
  ["1", "2", "3", "-"],
  ["C", "0", "=", "+"],
];

function formatNumber(value: number): string {
  const rounded = Number(value.toPrecision(12));
  return String(rounded);
}

function calculate(
  left: number,
  right: number,
  operator: string,
): number | null {
  switch (operator) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      return right === 0 ? null : left / right;
    default:
      return null;
  }
}

/** Calculator: four arithmetic operations, digits 0–9 and C. */
export const calcApp: AppDefinition = {
  id: "calc",
  get title() {
    return t("app.calc.title");
  },
  icon: "🧮",
  defaultSize: { w: 300, h: 340 },
  minSize: { w: 240, h: 280 },
  resizable: true,
  singleton: true,
  create() {
    const root = document.createElement("div");
    root.className = "app-root app-calc";

    const display = document.createElement("div");
    display.className = "calc-display";
    display.textContent = "0";

    const keypad = document.createElement("div");
    keypad.className = "calc-keypad";

    let current = "0";
    let stored: number | null = null;
    let operator: string | null = null;
    let waitingForOperand = false;
    let errored = false;

    const render = (): void => {
      display.textContent = current;
    };

    const reset = (): void => {
      current = "0";
      stored = null;
      operator = null;
      waitingForOperand = false;
      errored = false;
      render();
    };

    const fail = (): void => {
      current = t("calc.error");
      stored = null;
      operator = null;
      waitingForOperand = false;
      errored = true;
      render();
    };

    const inputDigit = (digit: string): void => {
      if (errored) {
        reset();
      }
      if (waitingForOperand || current === "0") {
        current = digit;
        waitingForOperand = false;
      } else if (current.length < 15) {
        current += digit;
      }
      render();
    };

    const chooseOperator = (nextOperator: string): void => {
      if (errored) {
        return;
      }
      if (operator !== null && !waitingForOperand && stored !== null) {
        const result = calculate(stored, Number(current), operator);
        if (result === null) {
          fail();
          return;
        }
        stored = result;
        current = formatNumber(result);
      } else if (!waitingForOperand) {
        stored = Number(current);
      }
      operator = nextOperator;
      waitingForOperand = true;
      render();
    };

    const equals = (): void => {
      if (errored || operator === null || stored === null) {
        return;
      }
      const result = calculate(stored, Number(current), operator);
      if (result === null) {
        fail();
        return;
      }
      current = formatNumber(result);
      stored = null;
      operator = null;
      waitingForOperand = true;
      errored = false;
      render();
    };

    const press = (key: string): void => {
      if (key === "C") {
        reset();
      } else if (key === "=") {
        equals();
      } else if (key === "+" || key === "-" || key === "*" || key === "/") {
        chooseOperator(key);
      } else if (/^[0-9]$/.test(key)) {
        inputDigit(key);
      }
    };

    for (const row of KEYS) {
      for (const key of row) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "calc-key";
        button.dataset["key"] = key;
        button.textContent = key;
        if (key === "=") {
          button.classList.add("calc-key-equals");
        }
        if (key === "C") {
          button.classList.add("calc-key-clear");
        }
        button.addEventListener("click", () => {
          press(key);
        });
        keypad.append(button);
      }
    }

    root.append(display, keypad);
    return {
      root,
      onLanguageChange: () => {
        if (errored) {
          current = t("calc.error");
          render();
        }
      },
    };
  },
};
